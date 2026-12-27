import { describe, expect, it } from "vitest";
import { createSampleCaseState } from "@/data/sampleCase";
import { AgentStepRequestSchema } from "@/lib/schemas";
import { executeToolCall } from "@/lib/tools";
import { isGiveUpOldSimBlocked } from "@/lib/validator";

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

  it("keeps planned accounts blocking Give up old SIM even if finish lists them as unresolved", () => {
    const sample = createSampleCaseState();
    const today = new Date().toISOString().slice(0, 10);
    sample.accounts = [
      {
        id: "acc-sbi",
        service: "State Bank of India (SBI)",
        category: "bank",
        evidenceIds: ["m05"],
        confidence: "high",
        reason: "Bank alerts",
        status: "old_sim",
      },
      {
        id: "acc-aadhaar",
        service: "Aadhaar (UIDAI)",
        category: "aadhaar",
        evidenceIds: ["m01"],
        confidence: "high",
        reason: "Aadhaar OTP",
        status: "waiting",
      },
    ];
    sample.plan = [
      {
        accountId: "acc-sbi",
        action: "Update SBI",
        needsOldSim: false,
        dependsOn: [],
        dueDate: today,
        reason: "Bank",
      },
      {
        accountId: "acc-aadhaar",
        action: "Update Aadhaar",
        needsOldSim: false,
        dependsOn: [],
        dueDate: today,
        reason: "ID",
      },
    ];

    const res = executeToolCall(
      "finish",
      {
        summary: "Finished migration review",
        unresolved: [
          { accountId: "acc-sbi", reason: "Not done yet" },
          { accountId: "acc-aadhaar", reason: "Not done yet" },
        ],
      },
      sample,
      1
    );

    expect(res.result.ok).toBe(true);
    expect(res.state.unresolvedItems).toHaveLength(0);
    expect(res.state.accounts.map((a) => a.status)).toEqual(["old_sim", "waiting"]);
    const gate = isGiveUpOldSimBlocked(res.state);
    expect(gate.blocked).toBe(true);
    expect(gate.unverifiedAccounts.map((a) => a.id)).toEqual([
      "acc-sbi",
      "acc-aadhaar",
    ]);
  });
});
