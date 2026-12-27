import { describe, expect, it } from "vitest";
import { createSampleCaseState } from "@/data/sampleCase";
import { AgentStepRequestSchema } from "@/lib/schemas";
import { executeToolCall } from "@/lib/tools";

describe("API request validation and tool error recovery", () => {
  it("validates AgentStepRequestSchema with CaseState", () => {
    const sample = createSampleCaseState();
    const parsed = AgentStepRequestSchema.safeParse({
      caseState: sample,
      history: [],
    });
    expect(parsed.success).toBe(true);
  });

  it("accepts a 3000-character instructionHint in AgentStepRequestSchema", () => {
    const sample = createSampleCaseState();
    const parsed = AgentStepRequestSchema.safeParse({
      caseState: sample,
      history: [],
      instructionHint: "x".repeat(3000),
    });
    expect(parsed.success).toBe(true);
  });

  it("returns tool errors gracefully so the model can correct itself", () => {
    const sample = createSampleCaseState();
    const badExclude = executeToolCall(
      "exclude_messages",
      { messageIds: ["missing-id-99"], reason: "marketing" },
      sample,
      1
    );
    expect(badExclude.result.ok).toBe(false);
    expect(badExclude.traceEvents[0]?.kind).toBe("validation_error");

    const badDraft = executeToolCall(
      "draft_request",
      {
        accountId: "acc-nonexistent",
        channel: "email",
        language: "en",
        body: "Please update my phone number.",
      },
      sample,
      2
    );
    expect(badDraft.result.ok).toBe(false);
    expect(badDraft.traceEvents[0]?.kind).toBe("validation_error");
  });
});
