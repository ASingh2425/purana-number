import { NextRequest, NextResponse } from "next/server";
import type { Content } from "@google/genai";
import { runAgentStep } from "@/lib/agent";
import { checkRateLimit } from "@/lib/rateLimit";
import { AgentStepRequestSchema } from "@/lib/schemas";

export const maxDuration = 60;

const MAX_BODY_BYTES = 512 * 1024; // 512 KB

export async function POST(req: NextRequest) {
  try {
    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      "local";

    const rate = checkRateLimit(ip);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          error: "Too many requests. Please wait a moment and try again.",
          code: "RATE_LIMIT",
        },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfterSeconds) },
        }
      );
    }

    const rawBody = await req.text();
    if (Buffer.byteLength(rawBody, "utf8") > MAX_BODY_BYTES) {
      return NextResponse.json(
        {
          error: "Request payload too large (max 512 KB).",
          code: "PAYLOAD_TOO_LARGE",
        },
        { status: 413 }
      );
    }

    let json: unknown;
    try {
      json = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { error: "Invalid JSON body.", code: "BAD_JSON" },
        { status: 400 }
      );
    }

    const parsed = AgentStepRequestSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid request schema.",
          details: parsed.error.issues.map((i) => i.message),
          code: "VALIDATION_ERROR",
        },
        { status: 400 }
      );
    }

    if (!process.env.GEMINI_API_KEY) {
      return NextResponse.json(
        {
          error:
            "GEMINI_API_KEY is not configured on the server. You can watch a recorded run instead.",
          code: "NO_API_KEY",
        },
        { status: 503 }
      );
    }

    const result = await runAgentStep({
      caseState: parsed.data.caseState,
      history: parsed.data.history as Content[],
      userAnswer: parsed.data.userAnswer,
      instructionHint: parsed.data.instructionHint,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    const errMessage =
      error instanceof Error ? error.message : "Agent step failed.";
    const isRateLimit = /\b(429|rate limit|RESOURCE_EXHAUSTED)\b/i.test(
      errMessage
    );

    return NextResponse.json(
      {
        error: isRateLimit
          ? "Gemini API rate limit reached. Try resuming shortly or watch the recorded run."
          : errMessage,
        code: isRateLimit ? "UPSTREAM_RATE_LIMIT" : "AGENT_ERROR",
      },
      { status: isRateLimit ? 429 : 500 }
    );
  }
}
