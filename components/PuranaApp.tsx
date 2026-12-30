"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createSampleCaseState, getNextDemoMessage } from "@/data/sampleCase";
import { UI_COPY, type Lang } from "@/lib/i18n";
import { getRecordedRun, hasRecordedRun } from "@/lib/recordedRun";
import { postAgentStep } from "@/lib/stepClient";
import type { CaseState } from "@/lib/types";
import { AccountDetailPanel } from "./AccountDetailPanel";
import { HandoverView } from "./HandoverView";
import { SwitchboardSvg } from "./SwitchboardSvg";
import { UploadPreviewModal } from "./UploadPreviewModal";
import { WorkLogRail } from "./WorkLogRail";

const STORAGE_KEY = "purana-number-case-v1";

function loadSavedCase(): CaseState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CaseState;
    if (parsed && typeof parsed.caseId === "string" && Array.isArray(parsed.messages)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function saveCase(state: CaseState | null): void {
  try {
    if (!state) {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // Storage quota or privacy mode failure handled gracefully
  }
}

export function PuranaApp() {
  const [lang, setLang] = useState<Lang>("en");
  const [caseState, setCaseState] = useState<CaseState | null>(null);
  const [savedExists, setSavedExists] = useState(false);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"switchboard" | "handover">("switchboard");
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [modelUsed, setModelUsed] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [retryNotice, setRetryNotice] = useState<string | null>(null);
  // What the agent was last told, kept until a step succeeds so Resume can resend it.
  const pendingInputRef = useRef<{ userAnswer?: string; instructionHint?: string }>({});
  const [isOffline, setIsOffline] = useState(false);

  const historyRef = useRef<unknown[]>([]);
  const abortRef = useRef<boolean>(false);

  const copy = UI_COPY[lang];

  useEffect(() => {
    const existing = loadSavedCase();
    if (existing) {
      setSavedExists(true);
    }
    setIsOffline(typeof navigator !== "undefined" && !navigator.onLine);
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    if (caseState && !caseState.recordedMode) {
      saveCase(caseState);
    }
  }, [caseState]);

  const runLoop = useCallback(
    async (
      initialState: CaseState,
      options?: { userAnswer?: string; instructionHint?: string; resetHistory?: boolean }
    ) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setRunError("You appear to be offline. Reconnect and press Resume agent.");
        setCaseState((prev) =>
          prev ? { ...prev, agentStatus: "error" } : initialState
        );
        return;
      }

      abortRef.current = false;
      setIsBusy(true);
      setRunError(null);

      if (options?.resetHistory) {
        historyRef.current = [];
      }

      let currentState: CaseState = {
        ...initialState,
        agentStatus: "running",
      };
      setCaseState(currentState);

      let userAnswer = options?.userAnswer;
      let instructionHint = options?.instructionHint;
      pendingInputRef.current = { userAnswer, instructionHint };

      try {
        while (!abortRef.current) {
          const data = await postAgentStep(
            {
              caseState: currentState,
              history: historyRef.current,
              userAnswer,
              instructionHint,
            },
            {
              isAborted: () => abortRef.current,
              onRetry: (attempt, total, delayMs) =>
                setRetryNotice(
                  `The AI service is busy. Trying again in ${delayMs / 1000} seconds (${attempt} of ${total}). Nothing is lost.`
                ),
            }
          );
          setRetryNotice(null);
          if (!data || abortRef.current) return;

          userAnswer = undefined;
          instructionHint = undefined;
          pendingInputRef.current = {};

          currentState = data.caseState as CaseState;
          historyRef.current = Array.isArray(data.history) ? data.history : [];
          if (data.modelUsed) setModelUsed(String(data.modelUsed));

          setCaseState(currentState);
          if (!selectedAccountId && currentState.accounts.length > 0) {
            setSelectedAccountId(currentState.accounts[0]!.id);
          }

          if (data.done || data.waitingForUser) {
            break;
          }
        }
      } catch (err) {
        if (abortRef.current) return;
        const msg =
          err instanceof Error ? err.message : "Agent run interrupted.";
        setRunError(msg);
        setCaseState({
          ...currentState,
          agentStatus: "error",
        });
      } finally {
        setRetryNotice(null);
        // An aborted run has handed the screen to a replay or a deleted case.
        if (!abortRef.current) setIsBusy(false);
      }
    },
    [selectedAccountId]
  );

  const startMeeraSample = () => {
    const sample = createSampleCaseState();
    setSelectedAccountId(null);
    setActiveTab("switchboard");
    setRunError(null);
    void runLoop(sample, { resetHistory: true });
  };

  const startRecordedRun = () => {
    const recorded = getRecordedRun();
    if (!recorded.steps.length) {
      setRunError("No recorded run fixture is saved yet.");
      return;
    }
    abortRef.current = true;
    setIsBusy(true);
    setRunError(null);
    setActiveTab("switchboard");
    setModelUsed(recorded.modelUsed || "gemini-3.8-flash (recorded)");

    let idx = 0;
    const playStep = () => {
      const snap = recorded.steps[idx];
      if (!snap) {
        setIsBusy(false);
        return;
      }
      setCaseState({
        ...snap,
        recordedMode: true,
      });
      if (snap.accounts.length > 0) {
        setSelectedAccountId((prev) => prev || snap.accounts[0]!.id);
      }
      idx += 1;
      if (idx < recorded.steps.length) {
        setTimeout(playStep, 700);
      } else {
        setIsBusy(false);
      }
    };
    playStep();
  };

  const handleResume = () => {
    if (!caseState || isBusy) return;
    const pending = pendingInputRef.current;
    const hint =
      pending.instructionHint ??
      (historyRef.current.length === 0
        ? `Resume the case from current state: ${caseState.accounts.length} accounts recorded, oldSimStatus=${caseState.oldSimStatus}, planSteps=${caseState.plan.length}. Inspect remaining items, ensure plan & drafts are valid, and finish.`
        : undefined);
    void runLoop(caseState, { userAnswer: pending.userAnswer, instructionHint: hint });
  };

  const handleSimStopsWorking = () => {
    if (!caseState || isBusy) return;
    const updated: CaseState = {
      ...caseState,
      oldSimStatus: "inactive",
      daysUntilOldSimEnds: 0,
      turnCount: 0,
      finishSummary: null,
      trace: [
        ...caseState.trace,
        {
          id: `tr-${Date.now()}-sim`,
          timestamp: new Date().toISOString(),
          turn: caseState.turnCount,
          kind: "user_action",
          summary: "Old SIM stopped working — asking agent to replan without old SIM.",
          ok: true,
        },
      ],
    };

    const hint = `URGENT UPDATE: The old SIM ending ${updated.oldNumberLast2} just STOPPED WORKING (oldSimStatus is now "inactive"). Do NOT re-scan messages or create new accounts. Reuse existing accountIds: ${updated.accounts
      .map((a) => `${a.id} (${a.service}, status=${a.status})`)
      .join("; ")}. Call lookup_change_route with lineStatus="inactive" for accounts whose steps had needsOldSim=true, then call set_plan with a new plan where NO step has needsOldSim=true, update drafts for branch/ATM/centre visits, and call finish().`;

    void runLoop(updated, { instructionHint: hint, resetHistory: true });
  };

  const handleDeliverNextMessage = () => {
    if (!caseState || isBusy) return;
    const nextMsg = getNextDemoMessage(caseState.demoMessageCursor);
    if (!nextMsg) return;

    const updated: CaseState = {
      ...caseState,
      messages: [...caseState.messages, nextMsg],
      demoMessageCursor: caseState.demoMessageCursor + 1,
      turnCount: 0,
      finishSummary: null,
      trace: [
        ...caseState.trace,
        {
          id: `tr-${Date.now()}-msg`,
          timestamp: new Date().toISOString(),
          turn: caseState.turnCount,
          kind: "user_action",
          summary: `Delivered incoming SMS [${nextMsg.id}] from ${nextMsg.sender}`,
          detail: nextMsg.body,
          ok: true,
        },
      ],
    };

    const accountSummary = updated.accounts
      .map((a) => {
        const senders = Array.from(
          new Set(
            updated.messages
              .filter((m) => a.evidenceIds.includes(m.id))
              .map((m) => m.sender)
          )
        ).join(",");
        return `${a.id} (${a.service}, status=${a.status}, knownSenders=[${senders}])`;
      })
      .join("; ");

    const hint = `NEW INCOMING MESSAGE arrived after plan creation: id="${nextMsg.id}", sender="${nextMsg.sender}", date="${nextMsg.date}", body="${nextMsg.body}". Compare its sender and content against the existing accounts: ${accountSummary}. Call verify_change for the matching account (verdict "verified" if clean confirmation, "failed" if it reports a failure/timeout, "suspicious" if phishing/OTP/link). If "failed", call set_plan to update that account's route. If rejected or suspicious, call exclude_messages("${nextMsg.id}", reason="phishing"). Then call finish().`;

    void runLoop(updated, { instructionHint: hint, resetHistory: true });
  };

  const handleConfirmByUser = (accountId: string) => {
    if (!caseState) return;
    const updated: CaseState = {
      ...caseState,
      accounts: caseState.accounts.map((a) =>
        a.id === accountId
          ? {
              ...a,
              status: "confirmed_by_user",
              verificationReason:
                "Confirmed by you after checking inside the official app.",
            }
          : a
      ),
      trace: [
        ...caseState.trace,
        {
          id: `tr-${Date.now()}-confirm`,
          timestamp: new Date().toISOString(),
          turn: caseState.turnCount,
          kind: "user_action",
          summary: `Confirmed by you in official app (${accountId})`,
          ok: true,
        },
      ],
    };
    setCaseState(updated);
  };

  const handleDeleteCase = () => {
    abortRef.current = true;
    saveCase(null);
    historyRef.current = [];
    pendingInputRef.current = {};
    setCaseState(null);
    setSavedExists(false);
    setSelectedAccountId(null);
    setRunError(null);
    setIsBusy(false);
  };

  const selectedAccount =
    caseState?.accounts.find((a) => a.id === selectedAccountId) || null;

  const securedCount =
    caseState?.accounts.filter(
      (a) => a.status === "verified" || a.status === "confirmed_by_user"
    ).length || 0;
  const requiredCount =
    caseState?.accounts.filter((a) => a.confidence !== "low").length || 0;

  // === SCREEN A: START ===
  if (!caseState) {
    return (
      <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-between px-4 py-8 md:px-8">
        <div>
          <header className="flex items-center justify-between border-b-2 border-[#17211C] pb-4">
            <span className="text-lg font-bold tracking-tight">{copy.brand}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setLang(lang === "en" ? "hi" : "en")}
                className="min-h-[44px] border border-[#17211C] bg-[#DCE3DD] px-3 py-1 text-xs font-bold hover:bg-[#B8C4BA]"
              >
                {lang === "en" ? "हिन्दी" : "English"}
              </button>
            </div>
          </header>

          <section className="mt-10 border-2 border-[#17211C] bg-[#DCE3DD] p-6 md:p-10">
            <p className="text-xs font-bold uppercase tracking-wider text-[#0B6E5B]">
              SIM-Swap &amp; Number Migration Switchboard
            </p>
            <h1 className="mt-2 text-3xl font-bold leading-tight text-[#17211C] md:text-5xl">
              {copy.headline}
            </h1>
            <p className="mt-4 max-w-xl text-base text-[#17211C] md:text-lg">
              {copy.subline}
            </p>

            <div className="mt-8 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={startMeeraSample}
                className="min-h-[48px] bg-[#0B6E5B] px-6 py-3 text-base font-bold text-white hover:bg-[#085446] focus-visible:outline-2 focus-visible:outline-[#17211C]"
              >
                {copy.trySample}
              </button>
              <button
                type="button"
                onClick={() => setShowUploadModal(true)}
                className="min-h-[48px] border-2 border-[#17211C] bg-[#F5F7F4] px-6 py-3 text-base font-bold text-[#17211C] hover:bg-[#B8C4BA]"
              >
                {copy.useExport}
              </button>
              {hasRecordedRun() && (
                <button
                  type="button"
                  onClick={startRecordedRun}
                  className="min-h-[48px] border border-[#17211C] bg-[#F5F7F4] px-5 py-3 text-base font-bold text-[#17211C] hover:bg-[#B8C4BA]"
                >
                  {copy.watchRecorded}
                </button>
              )}
              {savedExists && (
                <button
                  type="button"
                  onClick={() => {
                    const saved = loadSavedCase();
                    if (saved) setCaseState(saved);
                  }}
                  className="min-h-[48px] border border-[#17211C] bg-white px-4 py-3 text-sm font-bold text-[#17211C] hover:bg-[#F5F7F4]"
                >
                  Resume saved case
                </button>
              )}
            </div>

            <div className="mt-6 grid grid-cols-1 gap-3 border-t border-[#B8C4BA] pt-5 text-xs text-[#17211C] md:grid-cols-3">
              <div>
                <strong>1. Browser-first privacy</strong>
                <p className="mt-1 text-[#4A5951]">
                  XML, CSV, and pasted SMS are parsed and masked locally before
                  anything leaves your device.
                </p>
              </div>
              <div>
                <strong>2. Code-enforced safety</strong>
                <p className="mt-1 text-[#4A5951]">
                  Old-SIM rules, dependency order, recovery email priority, and
                  phishing checks are verified in TypeScript.
                </p>
              </div>
              <div>
                <strong>3. You stay in control</strong>
                <p className="mt-1 text-[#4A5951]">
                  No auto-sending, no fake completions. OTPs, face checks, and
                  branch visits stay with you.
                </p>
              </div>
            </div>
          </section>

          <p className="mt-4 text-xs text-[#4A5951]">{copy.privacyNotice}</p>
        </div>

        {showUploadModal && (
          <UploadPreviewModal
            onCancel={() => setShowUploadModal(false)}
            onStartCase={(newCase) => {
              setShowUploadModal(false);
              setSelectedAccountId(null);
              setActiveTab("switchboard");
              void runLoop(newCase, { resetHistory: true });
            }}
          />
        )}
      </main>
    );
  }

  // === SCREEN B: CASE SCREEN ===
  return (
    <div className="min-h-screen bg-[#F5F7F4] text-[#17211C]">
      {/* Persistent Recorded Run Banner */}
      {caseState.recordedMode && (
        <div
          role="status"
          className="no-print bg-[#D99A1E] px-4 py-2 text-center text-xs font-bold uppercase tracking-wider text-[#17211C]"
        >
          {copy.recordedBanner} — Replay of a saved sample trace
        </div>
      )}

      {/* Offline Banner */}
      {isOffline && (
        <div
          role="alert"
          className="no-print bg-[#C8321F] px-4 py-2 text-center text-xs font-bold text-white"
        >
          Offline mode: live agent calls are paused until your connection returns.
        </div>
      )}

      {/* Top Status Bar */}
      <header className="no-print border-b-2 border-[#17211C] bg-[#DCE3DD] px-4 py-3">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-lg font-bold tracking-tight">{copy.brand}</span>
            {caseState.isSample && (
              <span className="border border-[#17211C] bg-[#F5F7F4] px-2 py-0.5 text-xs font-bold">
                {copy.sampleNotice}
              </span>
            )}
            <span className="text-xs font-semibold text-[#4A5951]">
              {caseState.ownerName} (**{caseState.oldNumberLast2} → **
              {caseState.newNumberLast2})
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-bold tabular-nums">
            <span
              className="px-2.5 py-1 text-white"
              style={{
                backgroundColor:
                  caseState.oldSimStatus === "active" ? "#0B6E5B" : "#C8321F",
              }}
            >
              {copy.oldSimLabel}:{" "}
              {caseState.oldSimStatus === "active"
                ? copy.simActive
                : copy.simInactive}
            </span>
            <span className="border border-[#17211C] bg-[#F5F7F4] px-2.5 py-1">
              {caseState.daysUntilOldSimEnds} {copy.daysLeft}
            </span>
            <span className="border border-[#17211C] bg-[#F5F7F4] px-2.5 py-1">
              {copy.securedLabel}: {securedCount}/{requiredCount || caseState.accounts.length}
            </span>
            <button
              type="button"
              onClick={() => setLang(lang === "en" ? "hi" : "en")}
              className="min-h-[44px] border border-[#17211C] bg-[#F5F7F4] px-3 py-1 hover:bg-[#B8C4BA]"
            >
              {lang === "en" ? "हिं" : "EN"}
            </button>
            <button
              type="button"
              onClick={handleDeleteCase}
              className="min-h-[44px] border border-[#C8321F] bg-white px-3 py-1 text-[#C8321F] hover:bg-[#C8321F] hover:text-white"
            >
              {copy.deleteCase}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-3 py-4 md:px-6">
        {/* Error Banner with Resume + Recorded Fallback */}
        {retryNotice && (
          <div
            role="status"
            className="mb-4 border-2 border-[#D99A1E] bg-white p-3 text-sm font-semibold"
          >
            {retryNotice}
          </div>
        )}

        {runError && (
          <div
            role="alert"
            className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 border-2 border-[#C8321F] bg-white p-3 text-sm"
          >
            <div>
              <strong className="text-[#C8321F]">Agent error: </strong>
              <span>{runError}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={handleResume}
                className="min-h-[44px] border border-[#17211C] bg-[#DCE3DD] px-3 py-1.5 text-xs font-bold"
              >
                {copy.resumeRun}
              </button>
              {caseState.isSample && hasRecordedRun() && (
                <button
                  type="button"
                  onClick={startRecordedRun}
                  className="min-h-[44px] bg-[#D99A1E] px-3 py-1.5 text-xs font-bold text-[#17211C]"
                >
                  {copy.watchRecorded}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Navigation Tabs + Demo Controls (only in sample mode) */}
        <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "switchboard"}
              onClick={() => setActiveTab("switchboard")}
              className={`min-h-[44px] border px-4 py-2 text-sm font-bold ${
                activeTab === "switchboard"
                  ? "border-[#17211C] bg-[#17211C] text-white"
                  : "border-[#17211C] bg-[#DCE3DD] text-[#17211C]"
              }`}
            >
              {copy.switchboardTab}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "handover"}
              onClick={() => setActiveTab("handover")}
              className={`min-h-[44px] border px-4 py-2 text-sm font-bold ${
                activeTab === "handover"
                  ? "border-[#17211C] bg-[#17211C] text-white"
                  : "border-[#17211C] bg-[#DCE3DD] text-[#17211C]"
              }`}
            >
              {copy.handoverTab}
            </button>
          </div>

          {caseState.isSample && !caseState.recordedMode && (
            <div className="flex flex-wrap items-center gap-2 border border-[#17211C] bg-[#DCE3DD] px-3 py-1.5">
              <span className="text-xs font-bold uppercase tracking-wide text-[#4A5951]">
                {copy.demoControls}:
              </span>
              <button
                type="button"
                disabled={isBusy || caseState.oldSimStatus === "inactive"}
                onClick={handleSimStopsWorking}
                className="min-h-[44px] border border-[#C8321F] bg-white px-3 py-1 text-xs font-bold text-[#C8321F] hover:bg-[#C8321F] hover:text-white disabled:opacity-40"
              >
                {copy.simFailsBtn}
              </button>
              <button
                type="button"
                disabled={isBusy || caseState.demoMessageCursor >= 3}
                onClick={handleDeliverNextMessage}
                className="min-h-[44px] border border-[#17211C] bg-[#F5F7F4] px-3 py-1 text-xs font-bold text-[#17211C] hover:bg-[#17211C] hover:text-white disabled:opacity-40"
              >
                {copy.deliverNextBtn} ({caseState.demoMessageCursor}/3)
              </button>
            </div>
          )}
        </div>

        {/* Main Workspace */}
        {activeTab === "handover" ? (
          <HandoverView state={caseState} lang={lang} />
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-8">
              <SwitchboardSvg
                state={caseState}
                selectedAccountId={selectedAccountId}
                onSelectAccount={(id) => setSelectedAccountId(id)}
                lang={lang}
              />
              <AccountDetailPanel
                state={caseState}
                account={selectedAccount}
                onConfirmByUser={handleConfirmByUser}
                onAnswerQuestion={(ans) =>
                  void runLoop(caseState, { userAnswer: ans })
                }
                isBusy={isBusy}
              />
            </div>
            <div className="lg:col-span-4">
              <WorkLogRail
                state={caseState}
                lang={lang}
                modelUsed={modelUsed}
                onResume={handleResume}
                isBusy={isBusy}
              />
            </div>
          </div>
        )}

        <footer className="no-print mt-6 border-t border-[#B8C4BA] pt-3 text-xs text-[#4A5951]">
          {copy.privacyNotice}
        </footer>
      </main>
    </div>
  );
}
