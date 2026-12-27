# Purana Number

> **Sample data. No real messages.** Built for the hackathon track on trustworthy autonomous agents.

**Purana Number** is an AI agent that moves a person's digital life from an old Indian mobile number to a new one before the old number stops working or is reassigned. It is **not** a chatbot: there is no chat box—you watch an autonomous agent investigate masked SMS evidence, plan a safe dependency-respecting migration order, prepare drafts and calendar deadlines, and verify or reject incoming confirmations on a manual telephone exchange switchboard.

- **Live URL:** _Pending Vercel deployment_
- **Video Walkthrough:** _[Video placeholder — add Loom/YouTube link]_
- **Screenshot:** _[Screenshot placeholder — add switchboard screenshot after deployment]_

---

## The Problem & Who It Helps

In India, a mobile number is the single point of failure for Aadhaar, netbanking, UPI, DigiLocker, brokers, insurance, and email recovery. When someone moves abroad, loses an old SIM, or switches operators, DoT/TRAI rules allow disconnected numbers to enter a 90-day quarantine before reassignment (actual operator timelines vary). Giving up an old SIM out of order can permanently lock accounts—for instance, losing your old SIM before updating SBI or Aadhaar turns an online OTP update into an in-person branch or enrolment-centre visit, or changing a broker before your recovery email locks recovery.

Purana Number helps people changing or surrendering an Indian mobile number—students moving abroad, NRIs, people replacing lost SIMs, and families cleaning up legacy numbers—without sending sensitive OTPs or personal conversations to an LLM.

---

## 3-Step Flow

1. **Mask in the browser:** Load Meera Nair's 60-message sample case or upload your own SMS Backup & Restore XML, CSV, or pasted `date | sender | message` text (max 10 MB, XML external entities blocked). Personal contacts are dropped and OTPs, Aadhaar/account/card numbers, email usernames, phone numbers (except last 2 digits), amounts, and URL paths are masked locally before previewing *"What the AI will see"*.
2. **Investigate, plan & draft:** The agent inspects masked messages in batches, separates previous-owner and phishing messages into a hatched quarantine bay, looks up verified routes, builds a code-validated dependency plan, and prepares drafts and `.ics` deadlines.
3. **React & verify:** If the old SIM stops working or new SMS confirmations/failures/phishing arrive, the agent replans or verifies changes through strict TypeScript guards—never trusting sender names or malicious links alone.

---

## Why This Needs an Agent

A static checklist cannot inspect messy SMS exports, separate recycled-number messages addressed to a previous owner ("Ramesh"), resist prompt-injection phishing SMS, dynamically re-order dependencies around a recovery email, switch routes mid-flight when the old SIM dies, or reject spoofed confirmation texts that arrive after the plan is made. An agentic tool-use loop handles discovery, route lookup, plan repair on validation rejection, and live replanning, while deterministic TypeScript code enforces every safety invariant.

---

## Architecture

```mermaid
flowchart LR
  Browser["Browser (localStorage + SVG Switchboard)"] -->|"1. Parse & Mask Locally"| Preview["What the AI Will See Preview"]
  Preview -->|"2. Masked SMS + CaseState"| StepAPI["POST /api/agent/step (1 model call/req)"]
  StepAPI -->|"3. Native Function Calling + Thought Signatures"| Gemini["Gemini API (gemini-3.8-flash -> fallback 3.5-flash-lite)"]
  Gemini -->|"4. Tool Calls"| Tools["Typed Tool Executor (Zod)"]
  Tools -->|"5. Plan & Verify Guards"| Validator["lib/validator.ts (Cycles, SIM, Phishing)"]
  Validator -->|"Rejections returned to model"| Gemini
  Tools -->|"6. Updated CaseState + Trace"| Browser
```

---

## Tools

| Tool | Purpose | Key Validation / Guard |
| --- | --- | --- |
| `search_messages` | Search or paginate masked SMS | Zod bounds (`limit <= 60`) |
| `record_account` | Register linked account with cited IDs | Rejects missing, invented, or excluded `evidenceIds` |
| `exclude_messages` | Quarantine `previous_owner`, `phishing`, `marketing`, `personal` | Rejects unknown message IDs |
| `lookup_change_route` | Read curated routes in `data/routes.json` | Prevents hallucinated URLs, fees, or phone numbers |
| `set_plan` | Save ordered migration steps | Enforces `validatePlan()` rules; returns violations to model |
| `draft_request` | Draft email, branch letter, SMS, or in-app checklist | Blocks 12-digit Aadhaar strings; moves account to amber `waiting` |
| `create_deadline` | Add calendar deadline | Validates account ID and `YYYY-MM-DD` format |
| `ask_user` | Ask multiple-choice question only when plan changes | Pauses loop until user picks an option |
| `verify_change` | Verify post-plan confirmation SMS | Enforces `validateVerifyChange()` guards |
| `finish` | End run with summary and unresolved items | Requires every confirmed account to be planned or explained |

---

## What Code Enforces vs. What AI Decides

- **AI decides:** Which SMS belong to which service, which messages belong to a previous owner or phishing, how to batch tool calls, draft wording, and when to ask the user.
- **Code enforces (`lib/validator.ts` & `lib/privacy.ts`):**
  - Browser-side PII masking and personal-sender filtering before any API call.
  - XXE (`<!DOCTYPE` / `<!ENTITY`) rejection and 10 MB upload cap.
  - Rejection of invented or excluded `evidenceIds` in `record_account`.
  - Inactive old SIM forbids any step with `needsOldSim: true`.
  - Active old SIM requires `needsOldSim` steps to be due on or before the old SIM cutoff date.
  - Dependency existence and DFS cycle rejection.
  - Recovery email must precede accounts that depend on that email.
  - `"Give up old SIM"` must be the final step and stays locked while any required account is unverified.
  - `verify_change` rejects messages arriving before `planCreatedAt`, unallowed senders, suspicious links, OTP/PIN requests, or failure wording.

---

## Privacy & Rate Limiting

- **Browser-only parsing & masking:** Raw SMS exports never leave your browser. Only masked text is sent to Google's Gemini API via `POST /api/agent/step`.
- **No database, no login, no server message logs:** Case state stays in browser `localStorage` with a one-click **"Delete my case"** button.
- **Best-effort rate limiting:** `lib/rateLimit.ts` implements an in-memory per-IP rate limiter (`60 requests/min`). On serverless platforms like Vercel, in-memory rate limiting is best-effort per warm instance.

---

## Setup

```bash
npm install
cp .env.example .env.local
# Add GEMINI_API_KEY to .env.local
npm run dev
```

Environment variables (`.env.example`):
- `GEMINI_API_KEY` (server-side only)
- `GEMINI_MODEL=gemini-3.8-flash`
- `GEMINI_FALLBACK_MODEL=gemini-3.5-flash-lite`

---

## Tests & Live Eval Results

- **Unit & Validation Tests (`npm test`):** 12/12 passed across `tests/core.test.ts` (10 tests) and `tests/api.test.ts` (2 tests) covering PII masking, service-sender filtering, 10 MB file cap, XXE `<!DOCTYPE`/`<!ENTITY` rejection, SMS Backup & Restore XML / CSV / pasted text parsers, sample message count (60), invented evidence rejection, dependency cycles, inactive-SIM plan rejection, `"Give up old SIM"` gate, `verify_change` phishing rejection, and `.ics` calendar export.
- **Typecheck & Lint:** `tsc --noEmit` (0 errors) and `eslint` (0 errors).
- **Live Agent Eval (`npm run eval`, saved in [eval-results.json](eval-results.json)):**
  - Ran against Gemini API (`gemini-3.8-flash` primary with automatic timeout/backoff fallback to `gemini-3.5-flash-lite`; `modelUsed: "gemini-3.5-flash-lite"` during the eval run, `118.4 s` total across all 5 phases).
  - **Initial sample discovery & planning:** `7` turns, `11/11` accounts discovered (`0` missing), `4/4` previous-owner messages excluded, `3/3` phishing messages excluded, `initialPlanValid: true`.
  - **Old SIM stops working replanning:** `4` turns, `inactiveSimReplanValid: true` (all steps updated to `needsOldSim: false`).
  - **Incoming messages (1 -> 2 -> 3):**
    1. `demo-msg-1` (PayPulse confirmation from `JD-PAYPLS`): `paypulseVerified: true`
    2. `demo-msg-2` (SBI timeout failure from `VK-SBIINB`): `sbiFailureKeptUnverified: true` (replanned to SBI ATM IRATA / branch visit)
    3. `demo-msg-3` (Aadhaar phishing with OTP/MPIN + suspicious URL from `AX-918273`): `aadhaarPhishingRejected: true` (excluded as phishing)

---

## Sources & Verification

- **SBI Mobile Number Update Guidelines:** [retail.sbi.bank.in/retail/mobilenoupdateguidelines.htm](https://retail.sbi.bank.in/retail/mobilenoupdateguidelines.htm) (`official`, checked 2026-12-27)
- **Aadhaar (UIDAI):** [uidai.gov.in/en/my-aadhaar/update-aadhaar.html](https://uidai.gov.in/en/my-aadhaar/update-aadhaar.html) (`reported` app OTP + face check / enrolment centre route; fee omitted because UIDAI direct page could not be opened from this environment)
- **DoT/TRAI 90-day quarantine:** General regulatory safeguard; operator reassignment timelines vary and are not treated as an exact countdown.
- **All other services:** Marked `"General guidance. Confirm in the official app."`

---

## Limitations & Future Work

- SMS exports cannot reveal every account (e.g., services that only send emails or push notifications).
- Bank and telecom procedures change over time; users must confirm steps inside official apps and complete OTPs, face checks, and branch visits themselves.
- Future work: optional IMAP/Gmail read-only metadata discovery, regional Indian language drafts beyond English/Hindi, and persistent Redis rate limiting.

## AI Tools Used

- Google Gemini (`gemini-3.8-flash` primary, `gemini-3.5-flash-lite` fallback) via `@google/genai` SDK.
- Built autonomously with Antigravity AI coding assistant.
