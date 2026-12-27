"use client";

import React, { useState } from "react";
import type { Lang } from "@/lib/i18n";
import { UI_COPY } from "@/lib/i18n";
import type { AccountRecord, CaseState, PlanStep } from "@/lib/types";
import { isGiveUpOldSimBlocked } from "@/lib/validator";

interface SwitchboardSvgProps {
  state: CaseState;
  selectedAccountId: string | null;
  onSelectAccount: (accountId: string) => void;
  lang: Lang;
}

function statusStroke(status: AccountRecord["status"]): string {
  switch (status) {
    case "verified":
    case "confirmed_by_user":
      return "#0B6E5B"; // new line green
    case "waiting":
      return "#D99A1E"; // waiting amber
    case "unresolved":
    case "old_sim":
    default:
      return "#C8321F"; // old line red
  }
}

function statusSymbol(status: AccountRecord["status"]): string {
  switch (status) {
    case "verified":
      return "✓";
    case "confirmed_by_user":
      return "★";
    case "waiting":
      return "◐";
    case "unresolved":
      return "?";
    case "old_sim":
    default:
      return "●";
  }
}

function statusReadable(status: AccountRecord["status"]): string {
  switch (status) {
    case "verified":
      return "Verified";
    case "confirmed_by_user":
      return "Confirmed by you";
    case "waiting":
      return "Drafted / waiting";
    case "unresolved":
      return "Not sure";
    case "old_sim":
    default:
      return "On old number";
  }
}

export function SwitchboardSvg({
  state,
  selectedAccountId,
  onSelectAccount,
  lang,
}: SwitchboardSvgProps) {
  const copy = UI_COPY[lang];
  const [showExcluded, setShowExcluded] = useState(false);

  const accounts = state.accounts;
  const planMap = new Map<string, PlanStep>();
  state.plan.forEach((p) => planMap.set(p.accountId, p));

  const rowHeight = 52;
  const topPad = 48;
  const svgHeight = Math.max(260, topPad + Math.max(accounts.length, 1) * rowHeight + 36);
  const svgWidth = 860;
  const leftPanelX = 24;
  const rightPanelX = svgWidth - 184;
  const panelWidth = 160;
  const centerJackX = 430;

  const leftSocketX = leftPanelX + panelWidth - 12;
  const rightSocketX = rightPanelX + 12;

  const excludedDetails = state.excludedMessages.map((ex) => {
    const msg = state.messages.find((m) => m.id === ex.messageId);
    return { ...ex, msg };
  });

  const giveUpGate = isGiveUpOldSimBlocked(state);

  return (
    <section
      aria-label="Manual telephone switchboard"
      className="border border-[#B8C4BA] bg-[#DCE3DD] p-3 md:p-5"
    >
      {/* Legend strip with icons + colors (never color alone) */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#B8C4BA] pb-2.5 text-xs font-medium text-[#17211C]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#C8321F] text-[11px] font-bold text-white"
            >
              ●
            </span>
            {copy.oldLineTag}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#D99A1E] text-[11px] font-bold text-[#17211C]"
            >
              ◐
            </span>
            {copy.waitingTag}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#0B6E5B] text-[11px] font-bold text-white"
            >
              ✓
            </span>
            {copy.newLineTag}
          </span>
        </div>
        <span className="tabular-nums text-[#4A5951]">
          {accounts.length} {accounts.length === 1 ? "account" : "accounts"} mapped
        </span>
      </div>

      {/* Empty / Discovering / Finished-with-none state */}
      {accounts.length === 0 && (
        <div className="border border-dashed border-[#4A5951] bg-[#F5F7F4] p-6 text-center text-sm text-[#17211C]">
          {state.agentStatus === "running"
            ? "Scanning masked SMS messages and wiring accounts to the exchange..."
            : state.agentStatus === "finished"
              ? "No accounts tied to your old number were found in these messages."
              : "No accounts wired yet. Start or resume the agent to inspect messages."}
        </div>
      )}

      {/* DESKTOP HORIZONTAL SWITCHBOARD */}
      {accounts.length > 0 && (
        <div className="hidden md:block">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full h-auto select-none"
            role="img"
            aria-label={`Switchboard moving accounts from old number ending ${state.oldNumberLast2} to new number ending ${state.newNumberLast2}`}
          >
            {/* Left Brass/Steel Socket Panel: OLD NUMBER */}
            <rect
              x={leftPanelX}
              y={14}
              width={panelWidth}
              height={svgHeight - 28}
              fill="#F5F7F4"
              stroke="#17211C"
              strokeWidth={2}
              rx={4}
            />
            <text
              x={leftPanelX + panelWidth / 2}
              y={34}
              textAnchor="middle"
              fill="#17211C"
              fontSize={12}
              fontWeight={700}
            >
              {copy.oldSimLabel.toUpperCase()} **
              {state.oldNumberLast2}
            </text>
            <text
              x={leftPanelX + panelWidth / 2}
              y={49}
              textAnchor="middle"
              fill={state.oldSimStatus === "active" ? "#0B6E5B" : "#C8321F"}
              fontSize={11}
              fontWeight={600}
            >
              {state.oldSimStatus === "active"
                ? `${copy.simActive} · ${state.daysUntilOldSimEnds}d`
                : copy.simInactive}
            </text>

            {/* Right Socket Panel: NEW NUMBER */}
            <rect
              x={rightPanelX}
              y={14}
              width={panelWidth}
              height={svgHeight - 28}
              fill="#F5F7F4"
              stroke="#17211C"
              strokeWidth={2}
              rx={4}
            />
            <text
              x={rightPanelX + panelWidth / 2}
              y={34}
              textAnchor="middle"
              fill="#17211C"
              fontSize={12}
              fontWeight={700}
            >
              {copy.newSimLabel.toUpperCase()} **
              {state.newNumberLast2}
            </text>
            <text
              x={rightPanelX + panelWidth / 2}
              y={49}
              textAnchor="middle"
              fill="#0B6E5B"
              fontSize={11}
              fontWeight={600}
            >
              Target Line
            </text>

            {/* Center Trunk Column Label */}
            <text
              x={centerJackX}
              y={34}
              textAnchor="middle"
              fill="#4A5951"
              fontSize={11}
              fontWeight={700}
            >
              DISCOVERED ACCOUNTS
            </text>

            {/* Sockets + Cords + Account Jacks */}
            {accounts.map((acc, idx) => {
              const y = topPad + 24 + idx * rowHeight;
              const isMoved =
                acc.status === "verified" || acc.status === "confirmed_by_user";
              const isSelected = selectedAccountId === acc.id;
              const stroke = statusStroke(acc.status);
              const sym = statusSymbol(acc.status);
              const step = planMap.get(acc.id);

              // Cord endpoints: from center account jack to left (old) OR right (new)
              const jackLeftX = centerJackX - 115;
              const jackRightX = centerJackX + 115;

              const cordPath = isMoved
                ? `M ${jackRightX} ${y} C ${jackRightX + 55} ${y + 18}, ${rightSocketX - 55} ${y - 12}, ${rightSocketX} ${y}`
                : `M ${jackLeftX} ${y} C ${jackLeftX - 55} ${y + 18}, ${leftSocketX + 55} ${y - 12}, ${leftSocketX} ${y}`;

              const plugX = isMoved ? rightSocketX : leftSocketX;

              return (
                <g
                  key={acc.id}
                  style={{ cursor: "pointer" }}
                  onClick={() => onSelectAccount(acc.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectAccount(acc.id);
                    }
                  }}
                  tabIndex={0}
                  role="button"
                  aria-pressed={isSelected}
                  aria-label={`${acc.service}, ${statusReadable(acc.status)}${step?.needsOldSim ? ", needs old SIM" : ""}`}
                >
                  {/* Left & Right Brass Sockets */}
                  <circle
                    cx={leftSocketX}
                    cy={y}
                    r={7}
                    fill={isMoved ? "#DCE3DD" : stroke}
                    stroke="#17211C"
                    strokeWidth={1.5}
                  />
                  <circle
                    cx={rightSocketX}
                    cy={y}
                    r={7}
                    fill={isMoved ? stroke : "#DCE3DD"}
                    stroke="#17211C"
                    strokeWidth={1.5}
                  />

                  {/* Subtle guide rail across inactive side */}
                  <line
                    x1={leftSocketX + 8}
                    y1={y}
                    x2={rightSocketX - 8}
                    y2={y}
                    stroke="#B8C4BA"
                    strokeWidth={1}
                    strokeDasharray="3 4"
                  />

                  {/* Patch Cord (animated 600ms transition) */}
                  <path
                    d={cordPath}
                    fill="none"
                    stroke={stroke}
                    strokeWidth={isSelected ? 5 : 3.5}
                    strokeLinecap="round"
                    strokeDasharray={acc.status === "waiting" ? "8 5" : undefined}
                    style={{
                      transition: "all 600ms cubic-bezier(0.22, 1, 0.36, 1)",
                    }}
                  />

                  {/* Plug Head at Active Socket */}
                  <circle
                    cx={plugX}
                    cy={y}
                    r={5}
                    fill="#17211C"
                    style={{
                      transition: "all 600ms cubic-bezier(0.22, 1, 0.36, 1)",
                    }}
                  />

                  {/* Center Account Jack Plate (44px tall hit target) */}
                  <rect
                    x={jackLeftX}
                    y={y - 20}
                    width={230}
                    height={40}
                    rx={3}
                    fill={isSelected ? "#17211C" : "#F5F7F4"}
                    stroke={isSelected ? "#17211C" : stroke}
                    strokeWidth={isSelected ? 2.5 : 1.75}
                  />
                  {/* Status Icon Badge */}
                  <circle
                    cx={jackLeftX + 18}
                    cy={y}
                    r={10}
                    fill={stroke}
                  />
                  <text
                    x={jackLeftX + 18}
                    y={y + 4}
                    textAnchor="middle"
                    fill={acc.status === "waiting" ? "#17211C" : "#FFFFFF"}
                    fontSize={11}
                    fontWeight={700}
                  >
                    {sym}
                  </text>

                  {/* Account Name */}
                  <text
                    x={jackLeftX + 35}
                    y={y - 2}
                    fill={isSelected ? "#F5F7F4" : "#17211C"}
                    fontSize={12.5}
                    fontWeight={700}
                  >
                    {acc.service.length > 22
                      ? `${acc.service.slice(0, 21)}…`
                      : acc.service}
                  </text>
                  <text
                    x={jackLeftX + 35}
                    y={y + 12}
                    fill={isSelected ? "#DCE3DD" : "#4A5951"}
                    fontSize={10}
                    fontWeight={500}
                  >
                    {statusReadable(acc.status)}
                    {step?.needsOldSim ? " · Needs old SIM" : ""}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}

      {/* MOBILE VERTICAL SWITCHBOARD (designed for 380px width with short vertical cords) */}
      {accounts.length > 0 && (
        <div className="block md:hidden space-y-2">
          <div className="flex items-center justify-between border border-[#17211C] bg-[#F5F7F4] px-3 py-2 text-xs font-bold">
            <span>
              {copy.oldSimLabel} **{state.oldNumberLast2} (
              {state.oldSimStatus === "active"
                ? `${copy.simActive} ${state.daysUntilOldSimEnds}d`
                : copy.simInactive}
              )
            </span>
            <span aria-hidden="true">→</span>
            <span className="text-[#0B6E5B]">
              {copy.newSimLabel} **{state.newNumberLast2}
            </span>
          </div>

          <div className="space-y-1.5">
            {accounts.map((acc) => {
              const isMoved =
                acc.status === "verified" || acc.status === "confirmed_by_user";
              const isSelected = selectedAccountId === acc.id;
              const stroke = statusStroke(acc.status);
              const sym = statusSymbol(acc.status);
              const step = planMap.get(acc.id);

              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => onSelectAccount(acc.id)}
                  aria-pressed={isSelected}
                  className={`flex min-h-[48px] w-full items-center gap-2 border px-2.5 py-2 text-left transition-colors ${
                    isSelected
                      ? "border-[#17211C] bg-[#17211C] text-[#F5F7F4]"
                      : "border-[#B8C4BA] bg-[#F5F7F4] text-[#17211C]"
                  }`}
                >
                  {/* Short SVG horizontal plug cord */}
                  <svg
                    width="44"
                    height="24"
                    viewBox="0 0 44 24"
                    aria-hidden="true"
                    className="shrink-0"
                  >
                    <circle
                      cx="6"
                      cy="12"
                      r="4"
                      fill={isMoved ? "#DCE3DD" : stroke}
                      stroke="#17211C"
                      strokeWidth="1.2"
                    />
                    <path
                      d={
                        isMoved
                          ? "M 22 12 Q 30 6 38 12"
                          : "M 6 12 Q 14 18 22 12"
                      }
                      fill="none"
                      stroke={stroke}
                      strokeWidth="3"
                      strokeDasharray={
                        acc.status === "waiting" ? "4 3" : undefined
                      }
                      style={{
                        transition: "all 600ms cubic-bezier(0.22, 1, 0.36, 1)",
                      }}
                    />
                    <circle
                      cx="38"
                      cy="12"
                      r="4"
                      fill={isMoved ? stroke : "#DCE3DD"}
                      stroke="#17211C"
                      strokeWidth="1.2"
                    />
                  </svg>

                  <span
                    aria-hidden="true"
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                    style={{
                      backgroundColor: stroke,
                      color: acc.status === "waiting" ? "#17211C" : "#FFFFFF",
                    }}
                  >
                    {sym}
                  </span>

                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold">
                      {acc.service}
                    </span>
                    <span
                      className={`block text-xs ${
                        isSelected ? "text-[#DCE3DD]" : "text-[#4A5951]"
                      }`}
                    >
                      {statusReadable(acc.status)}
                      {step?.needsOldSim ? " · Needs old SIM" : ""}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Give up old SIM Gate Banner */}
      {state.plan.length > 0 && (
        <div
          className={`mt-3 flex flex-wrap items-center justify-between gap-2 border px-3 py-2 text-xs ${
            giveUpGate.blocked
              ? "border-[#C8321F] bg-[#F5F7F4] text-[#17211C]"
              : "border-[#0B6E5B] bg-[#0B6E5B] text-white"
          }`}
        >
          <span className="font-semibold">
            {giveUpGate.blocked
              ? `Final step "Give up old SIM" locked: ${giveUpGate.unverifiedAccounts.length} required ${
                  giveUpGate.unverifiedAccounts.length === 1
                    ? "account still unverified"
                    : "accounts still unverified"
                }.`
              : "All required accounts verified. Safe to give up the old SIM."}
          </span>
          <span className="tabular-nums font-bold">
            {giveUpGate.blocked ? "LOCKED" : "READY"}
          </span>
        </div>
      )}

      {/* Hatched Grey Quarantine Bay: Excluded / Previous Owner / Unsafe Messages */}
      <div
        className="mt-3 border border-[#4A5951] p-3"
        style={{
          backgroundImage:
            "repeating-linear-gradient(45deg, #D2D8D3, #D2D8D3 8px, #DCE3DD 8px, #DCE3DD 16px)",
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-xs font-bold uppercase tracking-wide text-[#17211C]">
              {copy.excludedTag}
            </span>
            <p className="text-xs text-[#17211C]">
              Kept disconnected from the board:{" "}
              <strong className="tabular-nums">{excludedDetails.length}</strong>{" "}
              messages (previous owner, phishing, marketing)
            </p>
          </div>
          {excludedDetails.length > 0 && (
            <button
              type="button"
              onClick={() => setShowExcluded((v) => !v)}
              className="min-h-[44px] border border-[#17211C] bg-[#F5F7F4] px-3 py-1.5 text-xs font-bold text-[#17211C] hover:bg-[#DCE3DD] focus-visible:outline-2 focus-visible:outline-[#17211C]"
            >
              {showExcluded ? "Hide quarantined SMS" : "Inspect quarantined SMS"}
            </button>
          )}
        </div>

        {showExcluded && excludedDetails.length > 0 && (
          <ul className="mt-3 max-h-56 space-y-1.5 overflow-y-auto border-t border-[#4A5951] pt-2 text-xs">
            {excludedDetails.map((item) => (
              <li
                key={item.messageId}
                className="border border-[#B8C4BA] bg-[#F5F7F4] p-2 text-[#17211C]"
              >
                <div className="flex items-center justify-between gap-2 font-bold">
                  <span>
                    {item.msg?.sender || item.messageId} · [{item.messageId}]
                  </span>
                  <span className="border border-[#4A5951] px-1.5 py-0.5 text-[10px] uppercase">
                    {item.reason.replace("_", " ")}
                  </span>
                </div>
                <p className="mt-1 text-[#4A5951]">
                  {item.msg?.body || "(Message body unavailable)"}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
