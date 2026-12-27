"use client";

import React, { useState } from "react";
import { parsePastedLines, parseUploadedFile } from "@/lib/parsers";
import { preFilterAndMaskMessages } from "@/lib/privacy";
import type { CaseState, ParsedPreview } from "@/lib/types";

interface UploadPreviewModalProps {
  onCancel: () => void;
  onStartCase: (newCase: CaseState) => void;
}

export function UploadPreviewModal({
  onCancel,
  onStartCase,
}: UploadPreviewModalProps) {
  const [ownerName, setOwnerName] = useState("My Case");
  const [oldLast2, setOldLast2] = useState("42");
  const [newLast2, setNewLast2] = useState("87");
  const [oldSimStatus, setOldSimStatus] = useState<"active" | "inactive">(
    "active"
  );
  const [daysLeft, setDaysLeft] = useState(14);
  const [pastedText, setPastedText] = useState("");
  const [preview, setPreview] = useState<ParsedPreview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    setPreview(null);
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      if (file.size > 10 * 1024 * 1024) {
        throw new Error(
          `File is ${(file.size / (1024 * 1024)).toFixed(1)} MB, which exceeds the 10 MB limit.`
        );
      }
      const text = await file.text();
      const raw = parseUploadedFile(file.name, text, file.size);
      const masked = preFilterAndMaskMessages(raw);
      if (masked.messages.length === 0) {
        setError(
          "No service-like SMS messages remained after dropping personal conversations."
        );
        return;
      }
      setPreview(masked);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not parse the selected file."
      );
    }
  };

  const handleParsePasted = () => {
    setError(null);
    setPreview(null);
    try {
      const raw = parsePastedLines(pastedText);
      const masked = preFilterAndMaskMessages(raw);
      if (masked.messages.length === 0) {
        setError(
          "No service-like SMS messages remained after filtering personal senders."
        );
        return;
      }
      setPreview(masked);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not parse pasted messages."
      );
    }
  };

  const handleContinue = () => {
    if (!preview) return;
    const cleanOld = oldLast2.replace(/\D/g, "").slice(-2).padStart(2, "0");
    const cleanNew = newLast2.replace(/\D/g, "").slice(-2).padStart(2, "0");

    const newCase: CaseState = {
      caseId: `user-${Date.now()}`,
      ownerName: ownerName.trim() || "My Case",
      oldNumberLast2: cleanOld,
      newNumberLast2: cleanNew,
      oldSimStatus,
      daysUntilOldSimEnds: oldSimStatus === "inactive" ? 0 : daysLeft,
      createdAt: new Date().toISOString(),
      planCreatedAt: null,
      isSample: false,
      messages: preview.messages,
      excludedMessages: [],
      accounts: [],
      plan: [],
      drafts: [],
      deadlines: [],
      pendingQuestion: null,
      agentStatus: "idle",
      turnCount: 0,
      finishSummary: null,
      unresolvedItems: [],
      trace: [],
      demoMessageCursor: 0,
      recordedMode: false,
    };
    onStartCase(newCase);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Upload or paste SMS export"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto border-2 border-[#17211C] bg-[#F5F7F4] p-5 text-[#17211C]">
        <div className="flex items-center justify-between border-b border-[#B8C4BA] pb-3">
          <h2 className="text-xl font-bold">Use my SMS export (browser-only masking)</h2>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] border border-[#17211C] px-3 py-1 text-sm font-bold hover:bg-[#DCE3DD]"
          >
            Close
          </button>
        </div>

        {/* Case Metadata */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-xs font-bold">
            Your name (optional)
            <input
              type="text"
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              className="mt-1 min-h-[44px] w-full border border-[#17211C] bg-white px-3 text-sm font-normal"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-bold">
              Old last 2 digits
              <input
                type="text"
                maxLength={2}
                value={oldLast2}
                onChange={(e) => setOldLast2(e.target.value)}
                className="mt-1 min-h-[44px] w-full border border-[#17211C] bg-white px-3 text-sm font-normal tabular-nums"
              />
            </label>
            <label className="block text-xs font-bold">
              New last 2 digits
              <input
                type="text"
                maxLength={2}
                value={newLast2}
                onChange={(e) => setNewLast2(e.target.value)}
                className="mt-1 min-h-[44px] w-full border border-[#17211C] bg-white px-3 text-sm font-normal tabular-nums"
              />
            </label>
          </div>

          <label className="block text-xs font-bold">
            Old SIM status
            <select
              value={oldSimStatus}
              onChange={(e) =>
                setOldSimStatus(e.target.value as "active" | "inactive")
              }
              className="mt-1 min-h-[44px] w-full border border-[#17211C] bg-white px-3 text-sm font-normal"
            >
              <option value="active">Active (can still receive OTPs)</option>
              <option value="inactive">Inactive (lost / disconnected)</option>
            </select>
          </label>

          {oldSimStatus === "active" && (
            <label className="block text-xs font-bold">
              Days until old SIM ends
              <input
                type="number"
                min={1}
                max={365}
                value={daysLeft}
                onChange={(e) => setDaysLeft(Number(e.target.value) || 1)}
                className="mt-1 min-h-[44px] w-full border border-[#17211C] bg-white px-3 text-sm font-normal tabular-nums"
              />
            </label>
          )}
        </div>

        {/* File input */}
        <div className="mt-4 border border-[#B8C4BA] bg-[#DCE3DD] p-3">
          <label className="block text-xs font-bold">
            Upload SMS Backup &amp; Restore XML or CSV (sender, date, body) — max 10 MB
            <input
              type="file"
              accept=".xml,.csv,.txt"
              onChange={handleFileChange}
              className="mt-2 block w-full text-sm"
            />
          </label>
        </div>

        {/* Or paste text */}
        <div className="mt-3">
          <label className="block text-xs font-bold">
            Or paste messages (one per line: date | sender | message)
            <textarea
              rows={4}
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              placeholder="2026-12-20 | VK-SBIINB | OTP 482910 for SBI A/c XX4821..."
              className="mt-1 w-full border border-[#17211C] bg-white p-2.5 text-sm font-normal"
            />
          </label>
          <button
            type="button"
            onClick={handleParsePasted}
            className="mt-2 min-h-[44px] border border-[#17211C] bg-[#DCE3DD] px-4 py-2 text-xs font-bold hover:bg-[#B8C4BA]"
          >
            Preview masked pasted text
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-3 border-2 border-[#C8321F] bg-white p-3 text-sm font-semibold text-[#C8321F]"
          >
            {error}
          </div>
        )}

        {/* What the AI will see preview */}
        {preview && (
          <div className="mt-4 border-2 border-[#0B6E5B] bg-white p-4">
            <h3 className="text-sm font-bold uppercase text-[#0B6E5B]">
              What the AI will see
            </h3>
            <div className="mt-2 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              <div className="border border-[#B8C4BA] bg-[#F5F7F4] p-2">
                <div className="text-[#4A5951]">Raw messages</div>
                <div className="text-base font-bold tabular-nums">
                  {preview.stats.totalRaw}
                </div>
              </div>
              <div className="border border-[#B8C4BA] bg-[#F5F7F4] p-2">
                <div className="text-[#4A5951]">Personal dropped</div>
                <div className="text-base font-bold tabular-nums">
                  {preview.stats.droppedPersonal}
                </div>
              </div>
              <div className="border border-[#B8C4BA] bg-[#F5F7F4] p-2">
                <div className="text-[#4A5951]">Sent to AI</div>
                <div className="text-base font-bold tabular-nums text-[#0B6E5B]">
                  {preview.stats.afterPreFilter}
                </div>
              </div>
              <div className="border border-[#B8C4BA] bg-[#F5F7F4] p-2">
                <div className="text-[#4A5951]">Items masked</div>
                <div className="text-base font-bold tabular-nums">
                  {preview.stats.maskedOtps +
                    preview.stats.maskedIds +
                    preview.stats.maskedEmails +
                    preview.stats.maskedPhones +
                    preview.stats.maskedAmounts +
                    preview.stats.maskedUrls}
                </div>
              </div>
            </div>

            <div className="mt-3 max-h-40 space-y-1.5 overflow-y-auto text-xs">
              {preview.sampleRows.map((row, idx) => (
                <div
                  key={idx}
                  className="border border-[#B8C4BA] bg-[#F5F7F4] p-2"
                >
                  <span className="font-bold">{row.sender}:</span>{" "}
                  <span>{row.maskedBody}</span>
                </div>
              ))}
            </div>

            <p className="mt-3 text-xs text-[#4A5951]">
              Only this masked SMS text is sent to Google&apos;s Gemini API.
              Never logged on the server.
            </p>

            <button
              type="button"
              onClick={handleContinue}
              className="mt-3 min-h-[44px] w-full bg-[#0B6E5B] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#085446]"
            >
              Continue with {preview.stats.afterPreFilter} masked messages
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
