/**
 * POST /api/analyze
 *
 * Runs the wallet analysis pipeline (see analyzeController.ts).
 * Applies per-IP rate limiting and returns HTTP 206 when data is partial.
 *
 * Body: {
 *   address: string,
 *   network?: "mainnet" | "sepolia",
 *   includeENS?: boolean
 * }
 */

import { NextRequest, NextResponse } from "next/server";
import { enqueueAnalysis } from "@/lib/api/analyzeController";
import {
  ANALYZE_RATE_LIMIT,
  checkRateLimit,
  getClientIp,
} from "@/lib/api/rateLimit";
import { handleApiError } from "@/lib/errors/errorHandler";
import { AppError } from "@/lib/errors/AppError";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const clientIp = getClientIp(req.headers);
    const limit = checkRateLimit(`analyze:${clientIp}`, ANALYZE_RATE_LIMIT);

    if (!limit.allowed) {
      const err = AppError.rateLimit();
      return NextResponse.json(
        { error: err.message, code: err.code },
        {
          status: 429,
          headers: {
            "Retry-After": String(limit.retryAfterSec ?? 60),
            "X-RateLimit-Remaining": "0",
          },
        },
      );
    }

    const body = await req.json();
    const { data, partial } = await enqueueAnalysis(body);

    return NextResponse.json(data, {
      status: partial ? 206 : 200,
      headers: {
        "X-RateLimit-Remaining": String(limit.remaining),
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
