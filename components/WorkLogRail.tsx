"use client";

import React from "react";
import type { Lang } from "@/lib/i18n";
import { UI_COPY } from "@/lib/i18n";
import type { CaseState } from "@/lib/types";

interface WorkLogRailProps {
  state: CaseState;
  lang: Lang;
  modelUsed: string | null;
  onResume: () => void;
  isBusy: boolean;
}

export function WorkLogRail({
  state,
  lang,
  modelUsed,
  onResume,
  isBusy,
}: WorkLogRailProps) {
  const copy = UI_COPY[lang];

  return (
    <aside
      aria-label={copy.workLogTitle}
      className="flex flex-col border border-[#B8C4BA] bg-[#F5F7F4] p-3 text-[#17211C]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#B8C4BA] pb-2">
        <div>
          <h2 className="text-sm font-bold uppercase tracking-wide">
            {copy.workLogTitle}
          </h2>
          <p className="tabular-nums text-xs text-[#4A5951]">
            Turn {state.turnCount} / 14
            {modelUsed ? ` · ${modelUsed}` : ""}
          </p>
        </div>
        {(state.agentStatus === "error" ||
          (state.agentStatus === "idle" && state.trace.length > 0)) &&
          !isBusy && (
            <button
              type="button"
              onClick={onResume}
              className="min-h-[44px] border border-[#17211C] bg-[#DCE3DD] px-3 py-1 text-xs font-bold hover:bg-[#B8C4BA]"
            >
              {copy.resumeRun}
            </button>
          )}
      </div>

      {state.finishSummary && (
        <div className="mt-2 border border-[#0B6E5B] bg-[#DCE3DD] p-2.5 text-xs">
          <span className="font-bold uppercase text-[#0B6E5B]">Summary</span>
          <p className="mt-0.5 text-[#17211C]">{state.finishSummary}</p>
        </div>
      )}

      <ol className="mt-2 max-h-[520px] space-y-1.5 overflow-y-auto pr-1 text-xs">
        {state.trace.length === 0 && (
          <li className="text-[#4A5951]">Waiting to start agent run...</li>
        )}
        {[...state.trace].reverse().map((ev) => (
          <li
            key={ev.id}
            className={`border-l-4 p-2 ${
              ev.kind === "validation_error" || !ev.ok
                ? "border-[#C8321F] bg-white"
                : ev.kind === "user_action"
                  ? "border-[#D99A1E] bg-white"
                  : "border-[#0B6E5B] bg-white"
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase text-[#4A5951]">
              <span>
                T{ev.turn} · {ev.toolName || ev.kind}
              </span>
              <span className="tabular-nums">
                {ev.timestamp.slice(11, 19)}
              </span>
            </div>
            <p className="mt-0.5 font-medium text-[#17211C]">{ev.summary}</p>
            {ev.detail && (
              <p className="mt-1 whitespace-pre-wrap text-[11px] text-[#C8321F]">
                {ev.detail}
              </p>
            )}
          </li>
        ))}
      </ol>
    </aside>
  );
}
