## Summary

Hardens the **`POST /api/analyze`** API boundary for security, validation, and reliability—aligned with backend/fintech evaluation focus.

### Changes

- **Rate limiting** — 10 requests/minute per IP with `Retry-After` and `X-RateLimit-Remaining` headers
- **Stricter validation** — invalid `network` values return `400` instead of silently using mainnet
- **Partial results** — returns **HTTP 206** when Alchemy/Etherscan/ENS data is incomplete (frontend already supports this)
- **Readiness probe** — `GET /api/health` reports service configuration without exposing secrets
- **Dev experience** — Windows-safe `server/dev.js` (cross-platform Next binary + ordered worker startup)

### Why this area?

`/api/analyze` is the highest-cost, highest-risk public endpoint. Rate limits and validation reduce abuse and misconfiguration; HTTP 206 makes incomplete on-chain data explicit to users.

### Scale path

- Replace in-memory rate limit store with Redis for multi-instance deploys
- Unify Next.js and worker pipelines into one shared module
- Route heavy analysis through the existing ZeroMQ worker + MongoDB persistence

### Full architecture write-up

See [`docs/EVALUATION.md`](./docs/EVALUATION.md) for answers to the four technical questions.

## Test plan

- [ ] `npm install && npm run dev`
- [ ] `GET /api/health` → `200` when keys configured, `503` when placeholders
- [ ] `POST /api/analyze` with valid wallet → `200` or `206` with profile
- [ ] `POST /api/analyze` with `network: "polygon"` → `400`
- [ ] 11+ rapid analyze requests from same IP → `429` with `Retry-After`
