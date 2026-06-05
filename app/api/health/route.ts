/**
 * GET /api/health
 *
 * Lightweight readiness probe for the Next.js API layer.
 * Reports whether required upstream keys are configured (never exposes values).
 */

import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { isConfigured } from "@/lib/core/env";

export const runtime = "nodejs";

export async function GET() {
  const services = {
    alchemy: isConfigured(config.alchemy.apiKey),
    etherscan: isConfigured(config.etherscan.apiKey),
    walletConnect: isConfigured(config.walletConnect.projectId),
  };

  const ready = services.alchemy && services.etherscan;

  return NextResponse.json(
    {
      status: ready ? "ok" : "degraded",
      services,
      timestamp: new Date().toISOString(),
    },
    { status: ready ? 200 : 503 },
  );
}
