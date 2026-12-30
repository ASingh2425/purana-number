import type { CaseState, PlanStep, TraceEvent } from "./types";
import { isGiveUpStep } from "./validator";

const MAX_FINISH_REJECTIONS = 2;
export const NOT_FINISHED_PREFIX = "Not finished yet:";

/** Events since the last user action or completed run. */
function currentRun(trace: TraceEvent[]): TraceEvent[] {
  let start = 0;
  trace.forEach((ev, idx) => {
    if (ev.kind === "user_action" || (ev.toolName === "finish" && ev.ok)) {
      start = idx + 1;
    }
  });
  return trace.slice(start);
}

/** Work that failed in this run and was never put right, in words for the user. */
export function findUnfinishedWork(state: CaseState): string[] {
  const run = currentRun(state.trace);
  const unfinished: string[] = [];

  // Calls made together share a turn, so only a later turn counts as a retry.
  const failedWithoutRetry = (tool: string) =>
    run.some(
      (ev, idx) =>
        ev.toolName === tool &&
        !ev.ok &&
        !run.slice(idx + 1).some((l) => l.toolName === tool && l.ok && l.turn !== ev.turn)
    );

  if (failedWithoutRetry("create_deadline")) {
    unfinished.push("Some calendar deadlines could not be saved.");
  }
  if (failedWithoutRetry("draft_request")) {
    unfinished.push("Some request drafts could not be prepared.");
  }

  // A failed change needs a new plan. A rejected verification changes nothing.
  const planIsStale = run.some(
    (ev, idx) =>
      !ev.ok &&
      (ev.toolName === "set_plan" ||
        (ev.toolName === "verify_change" && ev.kind === "tool_result")) &&
      !run.slice(idx + 1).some((l) => l.toolName === "set_plan" && l.ok)
  );
  const planNeedsDeadSim =
    state.oldSimStatus === "inactive" && state.plan.some((s) => s.needsOldSim);
  if (planIsStale || planNeedsDeadSim) {
    unfinished.push("The plan could not be updated, so the one shown is the earlier plan.");
  }

  return unfinished;
}

/** The agent gets a limited number of chances to put things right before the run may end. */
export function mayStillRetry(state: CaseState): boolean {
  const rejections = currentRun(state.trace).filter((ev) =>
    ev.summary.startsWith(NOT_FINISHED_PREFIX)
  ).length;
  return rejections < MAX_FINISH_REJECTIONS;
}

/**
 * Lets the agent send only the steps that changed. Steps it leaves out stay as
 * they were, and "Give up old SIM" always waits for every step in the plan.
 */
export function mergePlan(current: PlanStep[], submitted: PlanStep[]): PlanStep[] {
  const submittedIds = new Set(submitted.map((s) => s.accountId));
  const isPartial = current.some((s) => !submittedIds.has(s.accountId));
  if (current.length === 0 || !isPartial) return submitted;

  const changed = new Map(submitted.map((s) => [s.accountId, s]));
  const currentIds = new Set(current.map((s) => s.accountId));
  const merged = [
    ...current.map((s) => changed.get(s.accountId) ?? s),
    // Unknown or repeated steps stay in, so the validator can reject them.
    ...submitted.filter((s, i) => !currentIds.has(s.accountId) || submitted.findIndex((x) => x.accountId === s.accountId) !== i),
  ];

  const steps = merged.filter((s) => !isGiveUpStep(s));
  const lastDue = steps.reduce((max, s) => (s.dueDate > max ? s.dueDate : max), "");
  const giveUp = merged.filter(isGiveUpStep).map((s) => ({
    ...s,
    dependsOn: Array.from(new Set([...s.dependsOn, ...steps.map((x) => x.accountId)])),
    dueDate: s.dueDate < lastDue ? lastDue : s.dueDate,
  }));
  return [...steps, ...giveUp];
}

const DONE_CLAIM_RE =
  /\b(?:i|we)(?:\s+have|\s+had|['’]ve)?\s+(?:already\s+|now\s+|successfully\s+|just\s+)*(?:initiated|submitted|completed|updated|started|begun|requested|applied|verified|visited|raised|filed)\b|\b(?:has|have)\s+(?:already\s+|now\s+)?been\s+(?:initiated|submitted|completed|updated|started|requested|verified|raised|filed)\b|(?:अपडेट|शुरू|जमा|पूरा|पूरी|सत्यापित)\s*कर\s*(?:दिया|दी|दिए|लिया|ली|चुका|चुकी)/iu;
// "Confirm once it has been updated" and "my earlier request failed" are both honest.
const HONEST_CONTEXT_RE =
  /\b(?:once|when|until|if|whether|failed|unsuccessful|not received|not completed|timed out|could not)\b/i;

/** A draft may only ask. Returns the sentence that claims a step is done, if any. */
export function findDoneClaim(body: string): string | null {
  const sentences = body.split(/(?<=[.!?।])\s+|\n+/);
  return (
    sentences.find((s) => DONE_CLAIM_RE.test(s) && !HONEST_CONTEXT_RE.test(s))?.trim() ?? null
  );
}
