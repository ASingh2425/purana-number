import { describe, expect, it } from "vitest";
import { createSampleCaseState } from "@/data/sampleCase";
import { findDoneClaim, mergePlan } from "@/lib/runChecks";
import { executeToolCall } from "@/lib/tools";
import type { AccountStatus, CaseState, PlanStep } from "@/lib/types";

const DUE = new Date().toISOString().slice(0, 10);

const step = (accountId: string, extra: Partial<PlanStep> = {}): PlanStep => ({
  accountId,
  action: `Update ${accountId}`,
  needsOldSim: false,
  dependsOn: [],
  dueDate: DUE,
  reason: "Test",
  ...extra,
});

function caseWithPlan(aadhaar: AccountStatus = "old_sim"): CaseState {
  const state = createSampleCaseState();
  state.planCreatedAt = new Date(Date.now() - 60_000).toISOString();
  state.accounts = [
    { id: "acc-sbi", service: "State Bank of India (SBI)", category: "bank", evidenceIds: ["m05"], confidence: "high", reason: "Bank", status: "waiting" },
    { id: "acc-aadhaar", service: "Aadhaar (UIDAI)", category: "aadhaar", evidenceIds: ["m01"], confidence: "high", reason: "ID", status: aadhaar },
  ];
  state.plan = [
    step("acc-aadhaar"),
    step("acc-sbi"),
    step("give_up_old_sim", { action: "Give up old SIM", dependsOn: ["acc-aadhaar", "acc-sbi"] }),
  ];
  const date = new Date().toISOString();
  state.messages.push(
    { id: "phish", sender: "AX-918273", date, isIncoming: true, body: "UIDAI Update: Aadhaar CONFIRMED. Click http://uidai-confirm-kyc.example.com/[URL] and enter your OTP and MPIN." },
    { id: "fail", sender: "VK-SBIINB", date, isIncoming: true, body: "SBI Alert: Mobile number update request FAILED because SMS activation was not received in 4 hours." }
  );
  return state;
}

/** Runs tool calls as the agent loop does, one inner array per turn. */
function play(state: CaseState, turns: Array<Array<[string, unknown]>>) {
  let current = state;
  let result: Record<string, unknown> = {};
  turns.forEach((calls, i) => {
    for (const [name, args] of calls) {
      const out = executeToolCall(name, args, current, i + 1);
      current = { ...out.state, trace: [...out.state.trace, ...out.traceEvents] };
      result = out.result;
    }
  });
  return { state: current, result };
}

const finish = (summary = "All deadlines are set."): [string, unknown] => ["finish", { summary, unresolved: [] }];
const statusOf = (s: CaseState, id: string) => s.accounts.find((a) => a.id === id)?.status;

describe("untrusted messages leave the board alone", () => {
  it.each(["old_sim", "waiting", "verified"] as const)(
    "keeps a %s account as it was after phishing",
    (before) => {
      const { state } = play(caseWithPlan(before), [
        [["verify_change", { accountId: "acc-aadhaar", messageId: "phish", verdict: "suspicious", reason: "Asks for an OTP" }]],
      ]);
      expect(statusOf(state, "acc-aadhaar")).toBe(before);
      expect(state.excludedMessages).toContainEqual({ messageId: "phish", reason: "phishing" });
    }
  );

  it("ignores a failure alert from a sender it does not know", () => {
    const { state, result } = play(caseWithPlan("verified"), [
      [["verify_change", { accountId: "acc-aadhaar", messageId: "phish", verdict: "failed", reason: "Says it failed" }]],
    ]);
    expect(result.ok).toBe(false);
    expect(statusOf(state, "acc-aadhaar")).toBe("verified");
  });
});

describe("the summary cannot claim work that failed", () => {
  const badDeadline: [string, unknown] = ["create_deadline", { title: "Visit branch", date: DUE }];

  it("shows a readable error and sends the agent back to fix the deadline", () => {
    const first = play(caseWithPlan(), [[badDeadline, finish()]]);
    expect(first.result.ok).toBe(false);
    expect(first.state.finishSummary).toBeNull();
    const shown = first.state.trace.map((t) => t.summary).join("\n");
    expect(shown).toContain("create_deadline was not run: missing or invalid accountId.");
    expect(shown).not.toMatch(/[{}]/);

    const fixed = play(caseWithPlan(), [
      [badDeadline, finish()],
      [["create_deadline", { accountId: "acc-sbi", title: "Visit branch", date: DUE }], finish()],
    ]);
    expect(fixed.state.finishSummary).toBe("All deadlines are set.");
  });

  it("does not count a deadline saved in the same turn as a retry", () => {
    const { result } = play(caseWithPlan(), [
      [badDeadline, ["create_deadline", { accountId: "acc-sbi", title: "Visit branch", date: DUE }], finish()],
    ]);
    expect(result.ok).toBe(false);
  });

  it("ends the run with an honest note if the agent never fixes it", () => {
    const { state, result } = play(caseWithPlan(), [[badDeadline, finish()], [finish()], [finish()]]);
    expect(result.ok).toBe(true);
    expect(state.finishSummary).toContain("Some calendar deadlines could not be saved.");
  });
});

describe("the plan follows a failed change", () => {
  const failed: [string, unknown] = ["verify_change", { accountId: "acc-sbi", messageId: "fail", verdict: "failed", reason: "Timed out" }];

  it("cannot finish until the plan is updated, and accepts just the changed step", () => {
    expect(play(caseWithPlan(), [[failed], [finish()]]).result.ok).toBe(false);

    const { state, result } = play(caseWithPlan(), [
      [failed],
      [["set_plan", { steps: [step("acc-sbi", { action: "Visit SBI branch" })] }]],
      [finish("SBI needs a branch visit.")],
    ]);
    expect(result.ok).toBe(true);
    expect(state.plan.map((s) => s.accountId)).toEqual(["acc-aadhaar", "acc-sbi", "give_up_old_sim"]);
    expect(state.plan[1]?.action).toBe("Visit SBI branch");
  });

  it("moves saved deadlines to match the new plan", () => {
    const { state } = play(caseWithPlan(), [
      [["create_deadline", { accountId: "acc-sbi", title: "Update SBI by SMS", date: DUE }]],
      [["set_plan", { steps: [step("acc-sbi", { action: "Visit SBI branch", dueDate: "2099-01-01" })] }]],
    ]);
    expect(state.deadlines).toMatchObject([{ title: "Visit SBI branch", date: "2099-01-01" }]);
  });

  it("keeps Give up old SIM last and never earlier than a changed step", () => {
    const later = "2099-01-01";
    const merged = mergePlan(caseWithPlan().plan, [step("acc-sbi", { dueDate: later })]);
    expect(merged.at(-1)).toMatchObject({ accountId: "give_up_old_sim", dueDate: later });
  });

  it("does not say the old SIM is needed once it is inactive", () => {
    const ask = (lineStatus: string) =>
      play(caseWithPlan(), [[["lookup_change_route", { service: "State Bank of India (SBI)", category: "bank", lineStatus }]]]).result.needsOldSim;
    expect(ask("active")).toBe(true);
    expect(ask("inactive")).toBe(false);
  });
});

describe("drafts only ask", () => {
  it.each([
    // The first two are from real runs.
    "I have initiated the update via the mAadhaar app using biometric/face authentication and old-SIM OTP.",
    "I have completed the internet banking verification using my old SIM OTP.",
    "I've already submitted the form.",
    "My request has been submitted online.",
    "मैंने अनुरोध जमा कर दिया है।",
  ])("rejects: %s", (body) => expect(findDoneClaim(body)).not.toBeNull());

  it.each([
    "I am writing to request an update of my registered mobile number. Please tell me what documents you need.",
    "Kindly confirm once the number has been updated.",
    "My earlier online request, which I submitted on 2 January, failed.",
    "I have changed my mobile number and have enclosed a copy of my ID.",
    "कृपया मेरा मोबाइल नंबर अपडेट करें।",
  ])("allows: %s", (body) => expect(findDoneClaim(body)).toBeNull());

  it("does not save a rejected draft or move the account", () => {
    const { state, result } = play(caseWithPlan(), [
      [["draft_request", { accountId: "acc-aadhaar", channel: "email", language: "en", body: "Hello. I have initiated the update in the app." }]],
    ]);
    expect(result.ok).toBe(false);
    expect(state.drafts).toHaveLength(0);
    expect(statusOf(state, "acc-aadhaar")).toBe("old_sim");
  });
});
