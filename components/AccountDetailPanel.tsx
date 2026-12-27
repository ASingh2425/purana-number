"use client";

import React, { useState } from "react";
import type { AccountRecord, CaseState } from "@/lib/types";

interface AccountDetailPanelProps {
  state: CaseState;
  account: AccountRecord | null;
  onConfirmByUser: (accountId: string) => void;
  onAnswerQuestion: (answer: string) => void;
  isBusy: boolean;
}

export function AccountDetailPanel({
  state,
  account,
  onConfirmByUser,
  onAnswerQuestion,
  isBusy,
}: AccountDetailPanelProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (state.pendingQuestion) {
    return (
      <section
        aria-label="Agent question"
        className="border-2 border-[#D99A1E] bg-[#F5F7F4] p-4 text-[#17211C]"
      >
        <div className="text-xs font-bold uppercase tracking-wide text-[#D99A1E]">
          Agent needs your decision to continue
        </div>
        <h3 className="mt-1 text-base font-bold">
          {state.pendingQuestion.question}
        </h3>
        <div className="mt-3 flex flex-wrap gap-2">
          {state.pendingQuestion.options.map((opt) => (
            <button
              key={opt}
              type="button"
              disabled={isBusy}
              onClick={() => onAnswerQuestion(opt)}
              className="min-h-[44px] border border-[#17211C] bg-[#DCE3DD] px-3 py-2 text-sm font-bold text-[#17211C] hover:bg-[#17211C] hover:text-[#F5F7F4] disabled:opacity-50"
            >
              {opt}
            </button>
          ))}
        </div>
      </section>
    );
  }

  if (!account) {
    return (
      <section
        aria-label="Account details"
        className="border border-[#B8C4BA] bg-[#F5F7F4] p-4 text-sm text-[#4A5951]"
      >
        Select any patch cord on the switchboard to inspect SMS evidence,
        change route, source citation, prepared draft, and your next action.
      </section>
    );
  }

  const evidenceMessages = state.messages.filter((m) =>
    account.evidenceIds.includes(m.id)
  );
  const step = state.plan.find((p) => p.accountId === account.id);
  const drafts = state.drafts.filter((d) => d.accountId === account.id);
  const deadline = state.deadlines.find((d) => d.accountId === account.id);
  const route = account.route;

  const isDone =
    account.status === "verified" || account.status === "confirmed_by_user";

  const copyDraft = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  };

  return (
    <section
      aria-label={`Details for ${account.service}`}
      className="border border-[#17211C] bg-[#F5F7F4] p-4 text-[#17211C]"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#B8C4BA] pb-3">
        <div>
          <span className="text-xs font-bold uppercase tracking-wide text-[#4A5951]">
            {account.category} · confidence: {account.confidence}
          </span>
          <h2 className="text-xl font-bold">{account.service}</h2>
          <p className="mt-0.5 text-sm text-[#4A5951]">{account.reason}</p>
        </div>
        <span
          className="px-2.5 py-1 text-xs font-bold uppercase"
          style={{
            backgroundColor: isDone
              ? "#0B6E5B"
              : account.status === "waiting"
                ? "#D99A1E"
                : "#C8321F",
            color: account.status === "waiting" ? "#17211C" : "#FFFFFF",
          }}
        >
          {account.status === "verified"
            ? "Verified"
            : account.status === "confirmed_by_user"
              ? "Confirmed by you"
              : account.status === "waiting"
                ? "Waiting / Drafted"
                : account.status === "unresolved"
                  ? "Not sure"
                  : "On old number"}
        </span>
      </div>

      {/* ONE OBVIOUS NEXT ACTION BUTTON */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border border-[#B8C4BA] bg-[#DCE3DD] p-3">
        <div className="min-w-0 flex-1 text-xs">
          <span className="block font-bold uppercase text-[#4A5951]">
            Next action
          </span>
          <span className="mt-0.5 block text-sm font-semibold">
            {isDone
              ? account.verificationReason ||
                "Account number change is secured on your new SIM."
              : step?.action ||
                "Check in the official app, then confirm once updated."}
          </span>
          {deadline && (
            <span className="mt-1 block tabular-nums text-[#4A5951]">
              Due: {deadline.date} ({deadline.title})
            </span>
          )}
        </div>
        {!isDone && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onConfirmByUser(account.id)}
            className="min-h-[44px] shrink-0 bg-[#0B6E5B] px-4 py-2 text-sm font-bold text-white hover:bg-[#085446] disabled:opacity-50"
          >
            Check in official app & mark confirmed by you
          </button>
        )}
      </div>

      {/* Route + Source + Checked date */}
      {route && (
        <div className="mt-3 border border-[#B8C4BA] p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
            <span>
              Change route (
              {state.oldSimStatus === "active"
                ? "old SIM active"
                : "old SIM inactive"}
              )
            </span>
            <span className="border border-[#17211C] px-1.5 py-0.5 uppercase">
              {route.verification === "official"
                ? "Official source"
                : route.verification === "reported"
                  ? "Reported procedure"
                  : "General guidance. Confirm in the official app."}
            </span>
          </div>
          <p className="mt-1.5 text-sm text-[#17211C]">
            {state.oldSimStatus === "active"
              ? route.activeSimRoute
              : route.inactiveSimRoute}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-[#4A5951]">
            <span>
              Source:{" "}
              <a
                href={route.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-[#17211C]"
              >
                {route.sourceLabel}
              </a>
            </span>
            <span className="tabular-nums">Checked: {route.checkedOn}</span>
          </div>
        </div>
      )}

      {/* Plan Dependencies */}
      {step && step.dependsOn.length > 0 && (
        <p className="mt-2 text-xs text-[#4A5951]">
          Depends on:{" "}
          <strong className="text-[#17211C]">
            {step.dependsOn.join(", ")}
          </strong>{" "}
          — {step.reason}
        </p>
      )}

      {/* Drafts */}
      {drafts.length > 0 && (
        <div className="mt-3 space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-[#4A5951]">
            Prepared request draft (you send/submit it)
          </h3>
          {drafts.map((d) => (
            <div
              key={d.id}
              className="border border-[#B8C4BA] bg-white p-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold uppercase">
                  {d.channel.replace("_", " ")} ({d.language.toUpperCase()})
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => copyDraft(d.id, d.body)}
                    className="min-h-[44px] border border-[#17211C] px-3 py-1 font-bold hover:bg-[#DCE3DD]"
                  >
                    {copiedId === d.id ? "Copied" : "Copy draft"}
                  </button>
                  {d.channel === "email" && (
                    <a
                      href={`mailto:?subject=${encodeURIComponent(
                        `Mobile number update request - ${account.service}`
                      )}&body=${encodeURIComponent(d.body)}`}
                      className="inline-flex min-h-[44px] items-center border border-[#17211C] bg-[#DCE3DD] px-3 py-1 font-bold hover:bg-[#B8C4BA]"
                    >
                      Open in Mail
                    </a>
                  )}
                </div>
              </div>
              <pre className="mt-2 whitespace-pre-wrap font-sans text-sm text-[#17211C]">
                {d.body}
              </pre>
            </div>
          ))}
        </div>
      )}

      {/* Cited Evidence */}
      <div className="mt-3">
        <h3 className="text-xs font-bold uppercase tracking-wide text-[#4A5951]">
          Cited SMS evidence ({evidenceMessages.length})
        </h3>
        <ul className="mt-1.5 space-y-1.5 text-xs">
          {evidenceMessages.map((m) => (
            <li
              key={m.id}
              className="border border-[#B8C4BA] bg-white p-2.5"
            >
              <div className="flex items-center justify-between font-bold text-[#17211C]">
                <span>
                  [{m.id}] {m.sender}
                </span>
                <span className="tabular-nums text-[#4A5951]">
                  {m.date.slice(0, 10)}
                </span>
              </div>
              <p className="mt-1 text-[#17211C]">{m.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
