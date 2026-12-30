export interface PublicError {
  status: number;
  code: "UPSTREAM_BUSY" | "UPSTREAM_RATE_LIMIT" | "AGENT_ERROR";
  error: string;
}

/** Turns any provider error into a safe message. Raw provider JSON never reaches the user. */
export function toPublicError(err: unknown): PublicError {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  const status =
    err && typeof err === "object" && "status" in err
      ? Number((err as { status?: unknown }).status)
      : 0;

  if (status === 429 || /\b(429|rate limit|RESOURCE_EXHAUSTED)\b/i.test(msg)) {
    return {
      status: 429,
      code: "UPSTREAM_RATE_LIMIT",
      error:
        "The AI service has reached its limit for now. Your progress is saved. Resume shortly, or watch the recorded run.",
    };
  }
  if (
    status >= 500 ||
    /\b(500|502|503|504|UNAVAILABLE|overloaded|timed out|timeout|AbortError|fetch failed)\b/i.test(msg)
  ) {
    return {
      status: 503,
      code: "UPSTREAM_BUSY",
      error:
        "The AI service is busy right now. Your progress is saved. Resume in a moment, or watch the recorded run.",
    };
  }
  return {
    status: 500,
    code: "AGENT_ERROR",
    error: "The agent could not finish this step. Your progress is saved. Press Resume agent to try again.",
  };
}
