"use client";

import React from "react";
import { generateIcsCalendar } from "@/lib/ics";
import type { Lang } from "@/lib/i18n";
import { UI_COPY } from "@/lib/i18n";
import type { AccountRecord, CaseState, PlanStep } from "@/lib/types";
import { isGiveUpOldSimBlocked, isGiveUpStep } from "@/lib/validator";

interface HandoverViewProps {
  state: CaseState;
  lang: Lang;
}

interface GroupedItem {
  account?: AccountRecord;
  step?: PlanStep;
  label: string;
  detail: string;
  dueDate?: string;
}

export function HandoverView({ state, lang }: HandoverViewProps) {
  const copy = UI_COPY[lang];
  const today = new Date().toISOString().slice(0, 10);
  const giveUpGate = isGiveUpOldSimBlocked(state);

  const todayGroup: GroupedItem[] = [];
  const beforeSimGroup: GroupedItem[] = [];
  const inPersonGroup: GroupedItem[] = [];
  const notSureGroup: GroupedItem[] = [];

  for (const acc of state.accounts) {
    const step = state.plan.find((p) => p.accountId === acc.id);
    if (acc.confidence === "low" || acc.status === "unresolved") {
      notSureGroup.push({
        account: acc,
        step,
        label: acc.service,
        detail:
          acc.verificationReason ||
          acc.reason ||
          "Weak evidence. Confirm inside the official app before acting.",
      });
      continue;
    }

    const routeText =
      state.oldSimStatus === "active"
        ? acc.route?.activeSimRoute
        : acc.route?.inactiveSimRoute;

    const needsVisit =
      (state.oldSimStatus === "inactive" &&
        /branch|enrolment centre|seva kendra|atm|in person/i.test(
          `${step?.action || ""} ${routeText || ""}`
        )) ||
      /branch|enrolment centre|seva kendra/i.test(step?.action || "");

    if (needsVisit) {
      inPersonGroup.push({
        account: acc,
        step,
        label: acc.service,
        detail: step?.action || routeText || acc.reason,
        dueDate: step?.dueDate,
      });
      continue;
    }

    if (
      step &&
      (step.dueDate <= today || acc.category === "email" || step.needsOldSim)
    ) {
      todayGroup.push({
        account: acc,
        step,
        label: acc.service,
        detail: step.action,
        dueDate: step.dueDate,
      });
    } else {
      beforeSimGroup.push({
        account: acc,
        step,
        label: acc.service,
        detail: step?.action || routeText || acc.reason,
        dueDate: step?.dueDate,
      });
    }
  }

  const handleDownloadIcs = () => {
    const deadlines =
      state.deadlines.length > 0
        ? state.deadlines
        : state.plan
            .filter((p) => !isGiveUpStep(p))
            .map((p) => ({
              id: `dl-${p.accountId}`,
              accountId: p.accountId,
              title: p.action,
              date: p.dueDate,
            }));

    const content = generateIcsCalendar(deadlines, state.ownerName);
    const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `purana-number-${state.oldNumberLast2}-deadlines.ics`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderGroup = (title: string, items: GroupedItem[]) => (
    <div className="border border-[#B8C4BA] bg-[#F5F7F4] p-4">
      <h3 className="border-b border-[#B8C4BA] pb-2 text-sm font-bold uppercase tracking-wide text-[#17211C]">
        {title} ({items.length})
      </h3>
      {items.length === 0 ? (
        <p className="mt-2 text-xs text-[#4A5951]">None in this group.</p>
      ) : (
        <ul className="mt-2 space-y-2.5">
          {items.map((item, idx) => {
            const drafts = item.account
              ? state.drafts.filter((d) => d.accountId === item.account!.id)
              : [];
            const isDone =
              item.account?.status === "verified" ||
              item.account?.status === "confirmed_by_user";

            return (
              <li
                key={item.account?.id || idx}
                className="border border-[#B8C4BA] bg-white p-3 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">
                    {isDone ? "✓ " : "□ "}
                    {item.label}
                  </span>
                  {item.dueDate && (
                    <span className="tabular-nums text-xs text-[#4A5951]">
                      Due {item.dueDate}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-[#17211C]">{item.detail}</p>
                {drafts.map((d) => (
                  <div
                    key={d.id}
                    className="mt-2 border-t border-[#DCE3DD] pt-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold uppercase text-[#4A5951]">
                        {d.channel.replace("_", " ")} draft
                      </span>
                      <button
                        type="button"
                        onClick={() => navigator.clipboard?.writeText(d.body)}
                        className="min-h-[44px] border border-[#17211C] px-2.5 py-1 font-bold hover:bg-[#DCE3DD]"
                      >
                        Copy
                      </button>
                      {d.channel === "email" && (
                        <a
                          href={`mailto:?subject=${encodeURIComponent(
                            `Mobile number change - ${item.label}`
                          )}&body=${encodeURIComponent(d.body)}`}
                          className="inline-flex min-h-[44px] items-center border border-[#17211C] bg-[#DCE3DD] px-2.5 py-1 font-bold"
                        >
                          Open mailto
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  return (
    <section aria-label="Handover checklist" className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3 border border-[#17211C] bg-[#DCE3DD] p-4">
        <div>
          <h2 className="text-lg font-bold">
            Handover checklist — {state.ownerName} (**{state.oldNumberLast2} → **
            {state.newNumberLast2})
          </h2>
          <p className="text-xs text-[#4A5951]">
            {giveUpGate.blocked
              ? `Do not give up old SIM yet: ${giveUpGate.unverifiedAccounts.length} required accounts unverified.`
              : "All required accounts verified. Safe to surrender the old SIM."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleDownloadIcs}
            className="min-h-[44px] bg-[#0B6E5B] px-4 py-2 text-sm font-bold text-white hover:bg-[#085446]"
          >
            {copy.downloadIcs}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[44px] border border-[#17211C] bg-[#F5F7F4] px-4 py-2 text-sm font-bold hover:bg-[#DCE3DD]"
          >
            {copy.printChecklist}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {renderGroup("Today", todayGroup)}
        {renderGroup("Before SIM ends", beforeSimGroup)}
        {renderGroup("Visit in person", inPersonGroup)}
        {renderGroup("Not sure", notSureGroup)}
      </div>
    </section>
  );
}
