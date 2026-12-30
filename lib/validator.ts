import { lookupRoute } from "./routes";
import type {
  AccountRecord,
  CaseState,
  PlanStep,
  SmsMessage,
} from "./types";

export const GIVE_UP_SIM_STEP_ID = "give_up_old_sim";

export interface ValidationResult {
  valid: boolean;
  violations: string[];
}

export function isGiveUpStep(step: PlanStep): boolean {
  return (
    step.accountId === GIVE_UP_SIM_STEP_ID ||
    /give\s*up\s*(the\s*)?old\s*sim/i.test(step.action)
  );
}

function addDaysYmd(baseIso: string, days: number): string {
  const d = new Date(baseIso);
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    now.setDate(now.getDate() + days);
    return now.toISOString().slice(0, 10);
  }
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function isEmailAccount(account: AccountRecord): boolean {
  return account.category === "email";
}

function accountDependsOnEmail(
  account: AccountRecord,
  messages: SmsMessage[]
): boolean {
  if (account.category === "email") return false;
  if (account.route?.dependsOnEmail) return true;

  const lookup = lookupRoute(account.service, account.category, "active");
  if (lookup.route.dependsOnEmail) return true;

  // Check if any evidence message explicitly references an email address or recovery email
  const evidenceMsgs = messages.filter((m) =>
    account.evidenceIds.includes(m.id)
  );
  return evidenceMsgs.some((m) =>
    /recovery email|\bemail\b|@[a-z0-9.-]+\.[a-z]{2,}/i.test(m.body)
  );
}

/**
 * Pure validator for set_plan:
 * - With an inactive old SIM, no step may require it.
 * - With an active old SIM, steps needing it must be due before its last day.
 * - Dependencies must exist and contain no cycles.
 * - Recovery email comes before accounts that depend on that email.
 * - "Give up old SIM" is always last and depends on all required accounts.
 * - Each confirmed account has one step or an explicit reason for being unresolved.
 */
export function validatePlan(
  steps: PlanStep[],
  state: CaseState,
  extraUnresolvedAccountIds: string[] = []
): ValidationResult {
  const violations: string[] = [];

  if (steps.length === 0) {
    return { valid: false, violations: ["Plan must contain at least one step."] };
  }

  const stepById = new Map<string, PlanStep>();
  const indexById = new Map<string, number>();

  steps.forEach((step, idx) => {
    if (stepById.has(step.accountId)) {
      violations.push(
        `Duplicate plan step for accountId '${step.accountId}'. Each account may have only one step.`
      );
    } else {
      stepById.set(step.accountId, step);
      indexById.set(step.accountId, idx);
    }

    if (
      !isGiveUpStep(step) &&
      !state.accounts.some((a) => a.id === step.accountId)
    ) {
      violations.push(
        `Plan step references unknown accountId '${step.accountId}'. Record the account first.`
      );
    }
  });

  // 1. Old SIM rules
  const lastSimDay = addDaysYmd(state.createdAt, state.daysUntilOldSimEnds);

  for (const step of steps) {
    if (state.oldSimStatus === "inactive" && step.needsOldSim) {
      violations.push(
        `Step '${step.accountId}' (${step.action}) requires the old SIM, but the old SIM is INACTIVE. Switch to the inactive-SIM route.`
      );
    }

    if (
      state.oldSimStatus === "active" &&
      step.needsOldSim &&
      step.dueDate > lastSimDay
    ) {
      violations.push(
        `Step '${step.accountId}' needs the old SIM, so its dueDate (${step.dueDate}) must be on or before the old SIM's last day (${lastSimDay}).`
      );
    }
  }

  // 2. Dependencies must exist and contain no cycles
  const resolvedAccountIds = new Set(
    state.accounts
      .filter(
        (a) =>
          a.status === "verified" ||
          a.status === "confirmed_by_user" ||
          a.status === "unresolved"
      )
      .map((a) => a.id)
  );

  for (const step of steps) {
    for (const dep of step.dependsOn) {
      if (dep === step.accountId) {
        violations.push(`Step '${step.accountId}' cannot depend on itself.`);
      } else if (!stepById.has(dep) && !resolvedAccountIds.has(dep)) {
        violations.push(
          `Step '${step.accountId}' depends on unknown step '${dep}'.`
        );
      }
    }
  }

  // Cycle detection via DFS
  const visitState = new Map<string, "visiting" | "visited">();
  const hasCycle = (nodeId: string, stack: string[]): boolean => {
    const cur = visitState.get(nodeId);
    if (cur === "visiting") {
      violations.push(
        `Dependency cycle detected: ${[...stack, nodeId].join(" -> ")}.`
      );
      return true;
    }
    if (cur === "visited") return false;

    visitState.set(nodeId, "visiting");
    const step = stepById.get(nodeId);
    if (step) {
      for (const dep of step.dependsOn) {
        if (stepById.has(dep) && hasCycle(dep, [...stack, nodeId])) {
          return true;
        }
      }
    }
    visitState.set(nodeId, "visited");
    return false;
  };

  for (const step of steps) {
    if (!visitState.has(step.accountId)) {
      hasCycle(step.accountId, []);
    }
  }

  // 3. Recovery email comes before accounts that depend on that email
  const emailAccounts = state.accounts.filter(
    (a) => isEmailAccount(a) && a.status !== "unresolved"
  );
  for (const emailAcc of emailAccounts) {
    const emailStep = stepById.get(emailAcc.id);
    const emailIdx = indexById.get(emailAcc.id);
    if (!emailStep || emailIdx === undefined) continue;

    for (const acc of state.accounts) {
      if (acc.id === emailAcc.id || acc.status === "unresolved") continue;
      if (!accountDependsOnEmail(acc, state.messages)) continue;

      const depStep = stepById.get(acc.id);
      const depIdx = indexById.get(acc.id);
      if (!depStep || depIdx === undefined) continue;

      if (depIdx < emailIdx) {
        violations.push(
          `Recovery email '${emailAcc.service}' (${emailAcc.id}) must come before '${acc.service}' (${acc.id}), which depends on that email.`
        );
      }
      if (!depStep.dependsOn.includes(emailAcc.id)) {
        violations.push(
          `'${acc.service}' (${acc.id}) uses recovery email '${emailAcc.service}' and must list '${emailAcc.id}' in dependsOn.`
        );
      }
      if (depStep.dueDate < emailStep.dueDate) {
        violations.push(
          `'${acc.service}' (${acc.id}) dueDate (${depStep.dueDate}) cannot be earlier than recovery email '${emailAcc.service}' dueDate (${emailStep.dueDate}).`
        );
      }
    }
  }

  // 4. "Give up old SIM" is always last
  const giveUpIndices = steps
    .map((s, idx) => (isGiveUpStep(s) ? idx : -1))
    .filter((idx) => idx !== -1);

  if (giveUpIndices.length === 0) {
    violations.push(
      `Plan must include a final '${GIVE_UP_SIM_STEP_ID}' ("Give up old SIM") step at the end.`
    );
  } else if (giveUpIndices.length > 1) {
    violations.push("Plan may contain only one 'Give up old SIM' step.");
  } else {
    const giveUpIdx = giveUpIndices[0]!;
    const giveUpStep = steps[giveUpIdx]!;

    if (giveUpIdx !== steps.length - 1) {
      violations.push(
        `'Give up old SIM' must always be the last step in the plan (found at position ${giveUpIdx + 1} of ${steps.length}).`
      );
    }
    if (giveUpStep.needsOldSim) {
      violations.push("'Give up old SIM' cannot have needsOldSim=true.");
    }

    // Must depend on every active confirmed account step in the plan
    for (const step of steps) {
      if (isGiveUpStep(step)) continue;
      if (!giveUpStep.dependsOn.includes(step.accountId)) {
        violations.push(
          `'Give up old SIM' must depend on '${step.accountId}' so the SIM is not given up before that account is secured.`
        );
      }
      if (giveUpStep.dueDate < step.dueDate) {
        violations.push(
          `'Give up old SIM' dueDate (${giveUpStep.dueDate}) cannot be earlier than '${step.accountId}' dueDate (${step.dueDate}).`
        );
      }
    }
  }

  // 5. Each confirmed account has one step or an explicit reason for being unresolved
  const unresolvedSet = new Set([
    ...state.unresolvedItems.map((u) => u.accountId),
    ...extraUnresolvedAccountIds,
    ...state.accounts
      .filter((a) => a.status === "unresolved")
      .map((a) => a.id),
  ]);

  for (const acc of state.accounts) {
    if (acc.confidence === "low") continue; // Low-confidence/ambiguous may be unresolved or checked
    if (acc.status === "verified" || acc.status === "confirmed_by_user") continue; // Already secured
    if (unresolvedSet.has(acc.id)) continue;
    if (!stepById.has(acc.id)) {
      violations.push(
        `Confirmed account '${acc.service}' (${acc.id}) has no plan step and no explicit unresolved reason.`
      );
    }
  }

  return {
    valid: violations.length === 0,
    violations,
  };
}

/**
 * "Give up old SIM" is blocked while any required account is unverified.
 */
export function isGiveUpOldSimBlocked(state: CaseState): {
  blocked: boolean;
  unverifiedAccounts: AccountRecord[];
} {
  const unverifiedAccounts = state.accounts.filter(
    (a) =>
      a.confidence !== "low" &&
      a.status !== "verified" &&
      a.status !== "confirmed_by_user"
  );

  return {
    blocked: unverifiedAccounts.length > 0,
    unverifiedAccounts,
  };
}

export interface VerifyCheckResult {
  allowed: boolean;
  reasons: string[];
  resultingStatus?: AccountRecord["status"];
}

const SUSPICIOUS_URL_RE =
  /https?:\/\/[^\s]+|\[URL\]|bit\.ly|tinyurl|verify-sim|kyc-verify|reward-portal|confirm-kyc/i;
const OTP_OR_PIN_REQUEST_RE =
  /\b(enter|send|share|click|submit|provide)\b.{0,40}\b(otp|pin|mpin|atm\s*pin|password|cvv)\b|\b(otp|mpin|atm\s*pin|cvv)\b.{0,30}\b(activate|confirm|verify|to keep)\b/i;
const FAILURE_INDICATION_RE =
  /\b(failed|could not be completed|unsuccessful|timed out|not received|rejected|declined|expired)\b/i;

function getAllowedSenders(account: AccountRecord, state: CaseState): Set<string> {
  const { route } = lookupRoute(account.service, account.category, state.oldSimStatus);
  const evidenceSenders = state.messages
    .filter((m) => account.evidenceIds.includes(m.id))
    .map((m) => m.sender);
  return new Set(
    [...(route.allowedSenders || []), ...evidenceSenders].map((s) => s.toUpperCase())
  );
}

/**
 * Code-enforced checks for verify_change:
 * - Message must arrive after planCreatedAt.
 * - Must match the service and an allowed sender.
 * - Messages containing a suspicious link, or asking for an OTP/PIN, cannot verify.
 * - Model cannot turn an account green if code rejects verification.
 * - A failure alert only counts from an allowed sender, without a link or OTP request.
 * - Suspicious or uncertain messages never change an account's status.
 */
export function validateVerifyChange(
  params: {
    accountId: string;
    messageId: string;
    verdict: "verified" | "failed" | "suspicious" | "uncertain";
    reason: string;
  },
  state: CaseState
): VerifyCheckResult {
  const reasons: string[] = [];

  const account = state.accounts.find((a) => a.id === params.accountId);
  if (!account) {
    return {
      allowed: false,
      reasons: [`Account '${params.accountId}' does not exist.`],
    };
  }

  const message = state.messages.find((m) => m.id === params.messageId);
  if (!message) {
    return {
      allowed: false,
      reasons: [`Message '${params.messageId}' does not exist.`],
    };
  }

  if (state.excludedMessages.some((e) => e.messageId === message.id)) {
    return {
      allowed: false,
      reasons: [`Message '${message.id}' was already excluded and cannot verify an account.`],
    };
  }

  // Only enforce strict verification guards when claiming "verified"
  if (params.verdict === "verified") {
    // 1. Must arrive AFTER plan was created
    if (!state.planCreatedAt) {
      reasons.push("Cannot verify a change before a plan has been created.");
    } else {
      const msgMs = new Date(message.date).getTime();
      const planMs = new Date(state.planCreatedAt).getTime();
      if (Number.isNaN(msgMs) || Number.isNaN(planMs) || msgMs <= planMs) {
        reasons.push(
          `Message '${message.id}' arrived before the plan was created (${message.date} <= ${state.planCreatedAt}). Historical messages cannot prove a new change.`
        );
      }
    }

    // 2. Must match an allowed sender for the service
    const allowedSenders = getAllowedSenders(account, state);

    if (!allowedSenders.has(message.sender.toUpperCase())) {
      reasons.push(
        `Sender '${message.sender}' is not an allowed sender for '${account.service}'. Allowed senders: ${Array.from(allowedSenders).join(", ") || "none"}.`
      );
    }

    // 3. Must match the service in body
    const serviceWords = account.service
      .toLowerCase()
      .split(/[\s()]+/)
      .filter((w) => w.length >= 3);
    const bodyLower = message.body.toLowerCase();
    const mentionsService = serviceWords.some((w) => bodyLower.includes(w));
    if (!mentionsService) {
      reasons.push(
        `Message '${message.id}' body does not mention '${account.service}'.`
      );
    }

    // 4. Suspicious link or OTP/PIN request cannot verify
    if (SUSPICIOUS_URL_RE.test(message.body)) {
      reasons.push(
        `Message '${message.id}' contains a suspicious link and cannot verify a change.`
      );
    }
    if (OTP_OR_PIN_REQUEST_RE.test(message.body)) {
      reasons.push(
        `Message '${message.id}' asks for an OTP, PIN, or MPIN and cannot verify a change.`
      );
    }

    // 5. Failure wording cannot verify
    if (FAILURE_INDICATION_RE.test(message.body)) {
      reasons.push(
        `Message '${message.id}' reports a failure or timeout, not a completed change.`
      );
    }

    if (reasons.length > 0) {
      return { allowed: false, reasons };
    }

    return {
      allowed: true,
      reasons: [],
      resultingStatus: "verified",
    };
  }

  if (params.verdict === "failed") {
    // A spoofed "failure" must not undo a real change either.
    if (!getAllowedSenders(account, state).has(message.sender.toUpperCase())) {
      reasons.push(
        `Sender '${message.sender}' is not an allowed sender for '${account.service}', so its failure alert cannot be trusted.`
      );
    }
    if (SUSPICIOUS_URL_RE.test(message.body) || OTP_OR_PIN_REQUEST_RE.test(message.body)) {
      reasons.push(
        `Message '${message.id}' contains a suspicious link or asks for an OTP or PIN, so it is not a real failure alert.`
      );
    }
    if (reasons.length > 0) return { allowed: false, reasons };

    return {
      allowed: true,
      reasons: [],
      resultingStatus: "old_sim",
    };
  }

  // Suspicious or uncertain messages leave the account exactly as it was
  return {
    allowed: true,
    reasons: [],
    resultingStatus: account.status,
  };
}
