import type { GoogleGenAI } from "@google/genai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { callModelWithRetryAndFallback } from "@/lib/agent";
import { postAgentStep, RETRY_DELAYS_MS } from "@/lib/stepClient";
import { toPublicError } from "@/lib/upstreamErrors";

const RAW_503 =
  '{"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}';

const reply = (status: number, body: unknown) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

const noSleep = async () => {};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("surviving a busy AI service", () => {
  it("never shows raw provider JSON", () => {
    const result = toPublicError(new Error(RAW_503));
    expect(result.status).toBe(503);
    expect(result.code).toBe("UPSTREAM_BUSY");
    expect(result.error).not.toMatch(/[{}]|UNAVAILABLE/);
    expect(toPublicError(new Error("secret detail")).error).not.toContain("secret");
  });

  it("retries a busy step with the same body, hint included", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(reply(503, { error: "busy", code: "UPSTREAM_BUSY" }))
      .mockResolvedValueOnce(reply(504, "<html>Gateway timeout</html>"))
      .mockResolvedValueOnce(reply(200, { done: true }));
    const onRetry = vi.fn();
    const data = await postAgentStep(
      { instructionHint: "Old SIM stopped" },
      { fetchImpl, sleep: noSleep, onRetry }
    );
    expect(data).toEqual({ done: true });
    expect(onRetry).toHaveBeenCalledTimes(2);
    const bodies = fetchImpl.mock.calls.map((c) => c[1].body);
    expect(new Set(bodies).size).toBe(1);
    expect(bodies[0]).toContain("Old SIM stopped");
  });

  it("gives up with a readable message after the last retry", async () => {
    const fetchImpl = vi.fn(async () => reply(503, { error: "Busy. Progress saved." }));
    await expect(postAgentStep({}, { fetchImpl, sleep: noSleep })).rejects.toThrow(
      "Busy. Progress saved."
    );
    expect(fetchImpl).toHaveBeenCalledTimes(RETRY_DELAYS_MS.length + 1);
  });

  it("does not retry a missing key or a bad request", async () => {
    for (const res of [
      [503, { error: "No key", code: "NO_API_KEY" }],
      [400, { error: "Bad" }],
    ] as const) {
      const fetchImpl = vi.fn(async () => reply(res[0], res[1]));
      await expect(postAgentStep({}, { fetchImpl, sleep: noSleep })).rejects.toThrow();
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    }
  });

  it("stops quietly when the user leaves during a wait", async () => {
    let aborted = false;
    const fetchImpl = vi.fn(async () => reply(503, {}));
    const data = await postAgentStep(
      {},
      { fetchImpl, isAborted: () => aborted, sleep: async () => { aborted = true; } }
    );
    expect(data).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("gives four attempts when primary and fallback are the same model", async () => {
    vi.useFakeTimers();
    vi.stubEnv("GEMINI_MODEL", "same-model");
    vi.stubEnv("GEMINI_FALLBACK_MODEL", "same-model");
    const generateContent = vi
      .fn()
      .mockRejectedValueOnce(new Error(RAW_503))
      .mockRejectedValueOnce(new Error(RAW_503))
      .mockRejectedValueOnce(new Error(RAW_503))
      .mockResolvedValueOnce({ text: "ok" });
    const ai = { models: { generateContent } } as unknown as GoogleGenAI;
    const pending = callModelWithRetryAndFallback(ai, [], "");
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await pending).modelUsed).toBe("same-model");
    expect(generateContent).toHaveBeenCalledTimes(4);
  });

  it("stops inside the 60 second function limit when every call hangs", async () => {
    vi.useFakeTimers();
    vi.stubEnv("GEMINI_MODEL", "a");
    vi.stubEnv("GEMINI_FALLBACK_MODEL", "b");
    const ai = {
      models: { generateContent: () => new Promise(() => {}) },
    } as unknown as GoogleGenAI;
    let settled = false;
    callModelWithRetryAndFallback(ai, [], "").catch(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(55_000);
    expect(settled).toBe(true);
  });
});
