export const RETRY_DELAYS_MS = [3_000, 6_000, 12_000];

const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);
// 503 is also used for a missing key, which waiting cannot fix.
const NON_RETRYABLE_CODES = new Set(["NO_API_KEY"]);

interface StepOptions {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  isAborted?: () => boolean;
  onRetry?: (attempt: number, total: number, delayMs: number) => void;
}

/**
 * Sends one agent step. Each step is stateless on the server, so resending the
 * same body after a failure is safe and keeps any hint or answer inside it.
 * Returns null if the run was aborted while waiting.
 */
export async function postAgentStep(
  body: unknown,
  options: StepOptions = {}
): Promise<Record<string, unknown> | null> {
  const doFetch = options.fetchImpl ?? fetch;
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const payload = JSON.stringify(body);

  for (let attempt = 0; ; attempt += 1) {
    let message = "The connection dropped. Press Resume agent to continue.";
    let retryable = true;

    try {
      const res = await doFetch("/api/agent/step", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
      });
      // A platform timeout can return HTML instead of JSON.
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (res.ok && data) return data;

      retryable =
        RETRYABLE_STATUS.has(res.status) &&
        !NON_RETRYABLE_CODES.has(String(data?.code ?? ""));
      message =
        typeof data?.error === "string"
          ? data.error
          : "The AI service took too long. Press Resume agent to continue.";
    } catch {
      // Network failure: keep the default message and retry.
    }

    const delay = RETRY_DELAYS_MS[attempt];
    if (!retryable || delay === undefined) throw new Error(message);
    if (options.isAborted?.()) return null;
    options.onRetry?.(attempt + 1, RETRY_DELAYS_MS.length, delay);
    await sleep(delay);
    if (options.isAborted?.()) return null;
  }
}
