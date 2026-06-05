# Technical Evaluation — Hariom Parmar

This document accompanies the evaluation pull request for [proof-of-dev](https://github.com/AI-crypto1010/proof-of-dev). It answers Jesse’s architecture questions and explains the PR scope.

---

## PR summary

**Focus:** API architecture, security, and reliability for `POST /api/analyze`.

**Changes:**

| Area | Change |
|------|--------|
| Rate limiting | Per-IP fixed window (10 req/min) on `/api/analyze` with `Retry-After` |
| Validation | Reject invalid `network` values instead of silently defaulting to mainnet |
| Partial results | Return **HTTP 206** when upstream data is incomplete (UI already handles this) |
| Health probe | `GET /api/health` reports configured services without exposing secrets |
| Dev launcher | Windows-safe `server/dev.js` startup order for API + worker + Next |

---

## 1. Which part of the backend/API architecture would you improve first, and why?

**First priority: harden the public analysis API boundary.**

`POST /api/analyze` is the costliest and most abuse-prone endpoint (Alchemy + Etherscan calls per request). Today the Next.js route runs the full pipeline in-process while a separate Express worker duplicates similar logic—two paths, one product surface.

I would improve, in order:

1. **API gateway concerns** — rate limits, input validation, structured errors, readiness checks (this PR starts here).
2. **Single pipeline source of truth** — one shared analysis module consumed by Next.js and the ZeroMQ worker to avoid scoring/validation drift (`lib/` vs `server/scoring.js`).
3. **Async job contract** — enqueue analysis, poll `GET /result/:jobId`, persist in MongoDB for history; the worker stack exists but the UI still calls the synchronous Next route.

Reason: security and cost control protect production immediately; deduplication and async scale next without rewriting the product.

---

## 2. How would you design a reliable scoring / reputation service?

**Principles:** deterministic, explainable, versioned, and isolated from I/O.

| Layer | Responsibility |
|-------|----------------|
| **Ingestion** | Fetch deployments (Alchemy → Etherscan fallback), verification, optional ENS |
| **Normalization** | Validate addresses, dedupe contracts, apply consent filters |
| **Scoring engine** | Pure functions only (`lib/core/scoring.ts`) — same inputs always produce same score |
| **Profile builder** | Human explanations + warnings (`lib/core/reputation.ts`) |
| **Persistence** | Store `(wallet, chain_id, score_version, breakdown, analyzed_at)` |

**Reliability tactics:**

- **Score versioning** — e.g. `SCORE_VERSION=v2` in DB so rule changes do not overwrite historical meaning.
- **Idempotent writes** — upsert on `(wallet_address, chain_id)`.
- **Partial-result flag** — HTTP 206 / `partial: true` when upstreams fail; never pretend completeness.
- **Caps & anti-spam** — already present (deployment caps, burst detection).
- **Background enrichment** — unique interactors via worker queue (already sketched in `server/tasks.js`).

For scale: stateless scorer workers, Redis rate limits, MongoDB (or Postgres) for history, and cached Etherscan verification results with TTL.

---

## 3. Security risks in a Web3 wallet-analysis platform and mitigations

| Risk | Mitigation |
|------|------------|
| **API abuse / cost explosion** | Per-IP rate limits; optional API keys; cap contracts per request |
| **Injection / malformed input** | Strict address + network validation; never pass raw input to shell/RPC |
| **Secret leakage** | Server-only keys (`ETHERSCAN`, `ATTESTER_PRIVATE_KEY`); health endpoint exposes booleans only |
| **Delegated attestation abuse** | Validate profile shape; rate-limit `/api/attest`; bind attestation to session wallet |
| **Wallet phishing** | Clear UX; no seed prompts; WalletConnect project verification |
| **Incomplete data → wrong trust** | HTTP 206 + UI warnings when Alchemy/Etherscan/ENS fail |
| **Smart contract** | Soulbound NFT; audit `ProofOfDev.sol`; test mint/transfer restrictions |

---

## 4. Database models and indexing for scalable wallet history

Recommended collections (aligned with existing `server/db.js`):

**`wallet_profiles`**

```text
{ wallet_address, chain_id, first_seen_at, last_analyzed_at }
Unique index: (wallet_address, chain_id)
```

**`analysis_results`**

```text
{
  wallet_address, chain_id, score, tier, score_version,
  metrics_breakdown, contract_count, verified_contract_count,
  ens_name, unique_interactors, analyzed_at, partial_data
}
Unique index: (wallet_address, chain_id) — latest snapshot per chain
Secondary: (analyzed_at DESC) for recent lookups
Secondary: (score DESC) for leaderboards
```

**`job_results`** (short TTL)

```text
{ job_id, status, result, error, created_at }
TTL index: created_at (e.g. 1 hour)
Index: job_id
```

**`analysis_history`** (optional audit trail)

```text
{ wallet_address, chain_id, score, score_version, analyzed_at }
Index: (wallet_address, chain_id, analyzed_at DESC)
```

Use lowercase addresses, chain_id integers, and ObjectId or UUID job IDs. Shard by `chain_id` if volume grows.

---

## How this approach scales

- Swap in-memory rate limits for Redis when running multiple Next instances.
- Point `/api/analyze` at the worker queue for long-running wallets.
- Add score versioning before changing rules in production.
- Expose `GET /api/health` in load balancers and CI smoke tests.

---

## Local setup (Windows)

```bash
npm install
cp .env.example .env.local   # add Alchemy, Etherscan, WalletConnect keys
npm run dev
```

Open http://localhost:3000 — optional MongoDB for worker persistence.
