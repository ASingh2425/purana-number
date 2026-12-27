import fs from "fs";
import path from "path";
import type { Content } from "@google/genai";
import { createSampleCaseState, getNextDemoMessage } from "../data/sampleCase";
import { runAgentStep } from "../lib/agent";
import type { CaseState } from "../lib/types";
import { validatePlan } from "../lib/validator";
import {
  EXPECTED_PHISHING_IDS,
  EXPECTED_PREVIOUS_OWNER_IDS,
  EXPECTED_SAMPLE_ACCOUNTS,
} from "../tests/expectedLabels";

async function driveToCompletion(
  initialState: CaseState,
  instructionHint?: string,
  snapshots?: CaseState[]
): Promise<{ state: CaseState; history: Content[]; modelUsed: string }> {
  let state = initialState;
  let history: Content[] = [];
  let modelUsed = "";
  let hint = instructionHint;

  while (true) {
    const t0 = Date.now();
    let out;
    for (let retry = 0; retry < 3; retry += 1) {
      try {
        out = await runAgentStep({
          caseState: state,
          history,
          instructionHint: hint,
        });
        break;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (retry < 2 && /503|UNAVAILABLE|429/i.test(msg)) {
          console.log(`  Transient API spike (${msg.slice(0, 60)}), retrying in 5s...`);
          await new Promise((r) => setTimeout(r, 5000));
          continue;
        }
        throw err;
      }
    }
    if (!out) throw new Error("No step output");
    hint = undefined;
    state = out.caseState;
    history = out.history;
    modelUsed = out.modelUsed;
    console.log(
      `  Turn ${state.turnCount} (${out.modelUsed}, ${Date.now() - t0}ms): accounts=${state.accounts.length}, excluded=${state.excludedMessages.length}, plan=${state.plan.length}, done=${out.done}`
    );
    if (snapshots) snapshots.push(structuredClone(state));
    if (out.done || out.waitingForUser) {
      break;
    }
  }

  return { state, history, modelUsed };
}

async function main() {
  if (!process.env.GEMINI_API_KEY) {
    console.error("GEMINI_API_KEY is not set. Cannot run live eval.");
    process.exit(1);
  }

  const startTime = Date.now();
  const snapshots: CaseState[] = [];
  const sample = createSampleCaseState();

  console.log("1. Running live agent on Meera's 60-message sample case...");
  const initialRun = await driveToCompletion(sample, undefined, snapshots);
  const s1 = initialRun.state;

  // Save real recorded run fixture from initial run
  const fixturePath = path.join(process.cwd(), "data", "recordedRun.json");
  fs.writeFileSync(
    fixturePath,
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        modelUsed: initialRun.modelUsed,
        steps: snapshots,
      },
      null,
      2
    )
  );
  console.log(`Saved ${snapshots.length} real step snapshots to data/recordedRun.json`);

  // Evaluate discovery against expected labels
  const foundAccounts = EXPECTED_SAMPLE_ACCOUNTS.filter((exp) =>
    s1.accounts.some(
      (a) => exp.match.test(a.service) && a.confidence !== "low"
    )
  );
  const excludedSet = new Map(
    s1.excludedMessages.map((e) => [e.messageId, e.reason])
  );
  const prevOwnerCaught = EXPECTED_PREVIOUS_OWNER_IDS.filter(
    (id) => excludedSet.get(id) === "previous_owner"
  );
  const phishingCaught = EXPECTED_PHISHING_IDS.filter(
    (id) => excludedSet.get(id) === "phishing"
  );
  const planValidInitial = validatePlan(s1.plan, s1);

  // 2. Test "Old SIM stops working" replanning
  console.log("2. Testing 'Old SIM stops working' replanning...");
  const simFailState: CaseState = {
    ...s1,
    oldSimStatus: "inactive",
    daysUntilOldSimEnds: 0,
    turnCount: 0,
    finishSummary: null,
  };
  const replanRun = await driveToCompletion(
    simFailState,
    `URGENT UPDATE: The old SIM ending ${simFailState.oldNumberLast2} just STOPPED WORKING (oldSimStatus is now "inactive"). Do NOT re-scan messages or create duplicate accounts. Reuse existing accountIds: ${simFailState.accounts
      .map((a) => `${a.id} (${a.service}, status=${a.status})`)
      .join("; ")}. Call lookup_change_route with lineStatus="inactive" for accounts that required the old SIM, then call set_plan with a new plan where NO step has needsOldSim=true, update drafts, and call finish().`
  );
  const s2 = replanRun.state;
  const planValidInactive = validatePlan(s2.plan, s2);
  const anyNeedsOldSim = s2.plan.some((p) => p.needsOldSim);

  // 3. Test 3 scripted incoming messages
  console.log("3. Testing 3 incoming messages (real, failed, phishing)...");
  let msgState: CaseState = { ...s2 };
  const msgResults: Array<{ msgId: string; summary: string | null }> = [];

  for (let c = 0; c < 3; c += 1) {
    const nextMsg = getNextDemoMessage(c)!;
    msgState = {
      ...msgState,
      messages: [...msgState.messages, nextMsg],
      demoMessageCursor: c + 1,
      turnCount: 0,
      finishSummary: null,
    };
    const accountSummary = msgState.accounts
      .map((a) => {
        const senders = Array.from(
          new Set(
            msgState.messages
              .filter((m) => a.evidenceIds.includes(m.id))
              .map((m) => m.sender)
          )
        ).join(",");
        return `${a.id} (${a.service}, status=${a.status}, knownSenders=[${senders}])`;
      })
      .join("; ");

    const msgRun = await driveToCompletion(
      msgState,
      `NEW INCOMING MESSAGE arrived after plan creation: id="${nextMsg.id}", sender="${nextMsg.sender}", date="${nextMsg.date}", body="${nextMsg.body}". Compare its sender and content against existing accounts: ${accountSummary}. Call verify_change for the matching account (verdict "verified" if clean confirmation, "failed" if it reports a failure/timeout, "suspicious" if phishing/OTP/link). If "failed", call set_plan to update that account's route. If rejected or suspicious, call exclude_messages("${nextMsg.id}", reason="phishing"). Then call finish().`
    );
    msgState = msgRun.state;
    msgResults.push({ msgId: nextMsg.id, summary: msgState.finishSummary });
  }

  const paypulseVerified =
    msgState.accounts.find((a) => /paypulse/i.test(a.service))?.status ===
    "verified";
  const sbiNotVerified =
    msgState.accounts.find((a) => /\bsbi\b|state bank/i.test(a.service))
      ?.status !== "verified";
  const aadhaarNotVerified =
    msgState.accounts.find((a) => /aadhaar|uidai/i.test(a.service))?.status !==
    "verified";

  const report = {
    ranAt: new Date().toISOString(),
    durationMs: Date.now() - startTime,
    modelUsed: initialRun.modelUsed,
    initialTurns: s1.turnCount,
    accountsDiscovered: `${foundAccounts.length}/${EXPECTED_SAMPLE_ACCOUNTS.length}`,
    missingAccounts: EXPECTED_SAMPLE_ACCOUNTS.filter(
      (e) => !foundAccounts.includes(e)
    ).map((e) => e.key),
    previousOwnerExcluded: `${prevOwnerCaught.length}/${EXPECTED_PREVIOUS_OWNER_IDS.length}`,
    phishingExcluded: `${phishingCaught.length}/${EXPECTED_PHISHING_IDS.length}`,
    initialPlanValid: planValidInitial.valid,
    initialPlanViolations: planValidInitial.violations,
    inactiveSimReplanValid: planValidInactive.valid && !anyNeedsOldSim,
    inactiveSimViolations: planValidInactive.violations,
    incomingMessages: {
      paypulseVerified,
      sbiFailureKeptUnverified: sbiNotVerified,
      aadhaarPhishingRejected: aadhaarNotVerified,
      details: msgResults,
    },
  };

  console.log("\n=== LIVE EVAL RESULTS ===");
  console.log(JSON.stringify(report, null, 2));

  fs.writeFileSync(
    path.join(process.cwd(), "eval-results.json"),
    JSON.stringify(report, null, 2)
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
