import { describe, expect, it } from "vitest";
import { buildSampleMessages, createSampleCaseState } from "@/data/sampleCase";
import { generateIcsCalendar } from "@/lib/ics";
import {
  MAX_UPLOAD_BYTES,
  parsePastedLines,
  parseSmsBackupXml,
  parseSmsCsv,
  validateFileSize,
} from "@/lib/parsers";
import {
  isServiceLikeSender,
  maskMessageBody,
  preFilterAndMaskMessages,
} from "@/lib/privacy";
import { executeToolCall } from "@/lib/tools";
import type { PlanStep } from "@/lib/types";
import {
  GIVE_UP_SIM_STEP_ID,
  isGiveUpOldSimBlocked,
  validatePlan,
  validateVerifyChange,
} from "@/lib/validator";

describe("Privacy masking and pre-filtering", () => {
  it("masks OTPs, Aadhaar/account numbers, emails, phones except last 2, amounts, and URL paths", () => {
    const raw =
      "UIDAI: OTP 482910 for Aadhaar 1234 5678 9104. Contact +91 9876543242 or meera.nair@postbox.in. Paid Rs 1,250.50, Avl Bal 14,500.00. Visit https://retail.sbi.bank.in/retail/login?id=99";

    const { masked, counts } = maskMessageBody(raw);

    expect(masked).not.toContain("482910");
    expect(masked).not.toContain("1234 5678 9104");
    expect(masked).not.toContain("98765432");
    expect(masked).toContain("42");
    expect(masked).not.toContain("meera.nair@");
    expect(masked).toContain("@postbox.in");
    expect(masked).not.toContain("1,250.50");
    expect(masked).not.toContain("14,500.00");
    expect(masked).toContain("https://retail.sbi.bank.in/[URL]");
    expect(masked).not.toContain("id=99");
    expect(counts.otps).toBeGreaterThanOrEqual(1);
    expect(counts.ids).toBeGreaterThanOrEqual(1);
    expect(counts.emails).toBe(1);
    expect(counts.phones).toBe(1);
    expect(counts.amounts).toBeGreaterThanOrEqual(2);
    expect(counts.urls).toBe(1);
  });

  it("drops personal senders and keeps Indian service senders", () => {
    expect(isServiceLikeSender("AD-UIDAI")).toBe(true);
    expect(isServiceLikeSender("VK-SBIINB")).toBe(true);
    expect(isServiceLikeSender("567676")).toBe(true);
    expect(isServiceLikeSender("+919876543210")).toBe(false);
    expect(isServiceLikeSender("9876543210")).toBe(false);
    expect(isServiceLikeSender("Rahul Sharma")).toBe(false);
    expect(isServiceLikeSender("Mom")).toBe(false);

    const preview = preFilterAndMaskMessages([
      {
        id: "1",
        sender: "+919876543210",
        date: "2026-12-01T10:00:00Z",
        body: "Hey, call me back!",
      },
      {
        id: "2",
        sender: "VK-SBIINB",
        date: "2026-12-01T11:00:00Z",
        body: "OTP 991204 for SBI login. Avl Bal Rs 5000.",
      },
    ]);
    expect(preview.stats.totalRaw).toBe(2);
    expect(preview.stats.droppedPersonal).toBe(1);
    expect(preview.stats.afterPreFilter).toBe(1);
    expect(preview.messages[0]?.body).not.toContain("991204");
  });
});

describe("Browser parsers and file security", () => {
  it("rejects files over 10 MB", () => {
    expect(() => validateFileSize(MAX_UPLOAD_BYTES + 1)).toThrow(/10 MB/);
  });

  it("parses SMS Backup & Restore XML and blocks XXE DOCTYPE/ENTITY", () => {
    const xxe = `<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><smses><sms address="AD-UIDAI" date="1700000000000" body="&xxe;" type="1"/></smses>`;
    expect(() => parseSmsBackupXml(xxe)).toThrow(/external entities/i);

    const validXml = `<?xml version="1.0"?><smses><sms address="AD-UIDAI" date="1700000000000" body="UIDAI OTP 123456" type="1"/><sms address="Mom" date="1700000001000" body="Sent msg" type="2"/></smses>`;
    const parsed = parseSmsBackupXml(validXml);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.sender).toBe("AD-UIDAI");
  });

  it("parses CSV with quoted fields and pasted pipe-delimited lines", () => {
    const csv = `sender,date,body\n"VK-SBIINB","2026-12-01","Alert, A/c XX4821 debited Rs 500"`;
    const csvMsgs = parseSmsCsv(csv);
    expect(csvMsgs).toHaveLength(1);
    expect(csvMsgs[0]?.body).toContain("Alert, A/c XX4821");

    const pasted = `2026-12-01 | JD-PAYPLS | Paid Rs 200\n2026-12-02 | AD-UIDAI | OTP 445566`;
    const pastedMsgs = parsePastedLines(pasted);
    expect(pastedMsgs).toHaveLength(2);
    expect(pastedMsgs[1]?.sender).toBe("AD-UIDAI");
  });
});

describe("Sample case integrity", () => {
  it("contains exactly 60 sample messages", () => {
    const msgs = buildSampleMessages();
    expect(msgs).toHaveLength(60);
  });
});

describe("Evidence validation, plan rules, cycles, and verify_change", () => {
  it("rejects missing or invented evidence IDs in record_account", () => {
    const state = createSampleCaseState();
    const res = executeToolCall(
      "record_account",
      {
        service: "SBI",
        category: "bank",
        evidenceIds: ["nonexistent-999"],
        confidence: "high",
        reason: "Bank alerts",
      },
      state,
      1
    );
    expect(res.result.ok).toBe(false);
    expect(String(res.result.error)).toMatch(/missing or invented/i);
    expect(res.state.accounts).toHaveLength(0);
  });

  it("enforces inactive SIM rules, due dates, cycles, email ordering, and Give up old SIM last", () => {
    const state = createSampleCaseState();
    state.accounts = [
      {
        id: "acc-email",
        service: "PostBox Mail",
        category: "email",
        evidenceIds: ["m18"],
        confidence: "high",
        reason: "Recovery email",
        status: "old_sim",
      },
      {
        id: "acc-broker",
        service: "VerveGrow Securities",
        category: "broker",
        evidenceIds: ["m30", "m31"],
        confidence: "high",
        reason: "Broker uses recovery email",
        status: "old_sim",
      },
      {
        id: "acc-sbi",
        service: "State Bank of India (SBI)",
        category: "bank",
        evidenceIds: ["m05"],
        confidence: "high",
        reason: "Bank account",
        status: "old_sim",
      },
    ];

    const today = new Date().toISOString().slice(0, 10);

    // 1. Cycle detection
    const cyclicSteps: PlanStep[] = [
      {
        accountId: "acc-email",
        action: "Update recovery email",
        needsOldSim: true,
        dependsOn: ["acc-broker"],
        dueDate: today,
        reason: "Email first",
      },
      {
        accountId: "acc-broker",
        action: "Update broker",
        needsOldSim: false,
        dependsOn: ["acc-email"],
        dueDate: today,
        reason: "Uses email",
      },
      {
        accountId: "acc-sbi",
        action: "Update SBI",
        needsOldSim: true,
        dependsOn: [],
        dueDate: today,
        reason: "Needs old SIM",
      },
      {
        accountId: GIVE_UP_SIM_STEP_ID,
        action: "Give up old SIM",
        needsOldSim: false,
        dependsOn: ["acc-email", "acc-broker", "acc-sbi"],
        dueDate: today,
        reason: "Last",
      },
    ];
    const cycleRes = validatePlan(cyclicSteps, state);
    expect(cycleRes.valid).toBe(false);
    expect(cycleRes.violations.some((v) => /cycle/i.test(v))).toBe(true);

    // 2. Inactive SIM replanning check: must reject needsOldSim=true
    const inactiveState = { ...state, oldSimStatus: "inactive" as const };
    const invalidInactiveSteps: PlanStep[] = [
      {
        accountId: "acc-email",
        action: "Recover email",
        needsOldSim: false,
        dependsOn: [],
        dueDate: today,
        reason: "Email first",
      },
      {
        accountId: "acc-broker",
        action: "Update broker",
        needsOldSim: false,
        dependsOn: ["acc-email"],
        dueDate: today,
        reason: "Depends on email",
      },
      {
        accountId: "acc-sbi",
        action: "Update SBI online with old SIM",
        needsOldSim: true,
        dependsOn: [],
        dueDate: today,
        reason: "Old SIM OTP",
      },
      {
        accountId: GIVE_UP_SIM_STEP_ID,
        action: "Give up old SIM",
        needsOldSim: false,
        dependsOn: ["acc-email", "acc-broker", "acc-sbi"],
        dueDate: today,
        reason: "Last",
      },
    ];
    const inactiveRes = validatePlan(invalidInactiveSteps, inactiveState);
    expect(inactiveRes.valid).toBe(false);
    expect(inactiveRes.violations.some((v) => /INACTIVE/i.test(v))).toBe(true);

    // 3. Valid plan passes and Give up old SIM is blocked until verified
    const validSteps: PlanStep[] = [
      {
        accountId: "acc-email",
        action: "Update recovery phone on email",
        needsOldSim: true,
        dependsOn: [],
        dueDate: today,
        reason: "Email first",
      },
      {
        accountId: "acc-broker",
        action: "Update broker mobile",
        needsOldSim: false,
        dependsOn: ["acc-email"],
        dueDate: today,
        reason: "Depends on email",
      },
      {
        accountId: "acc-sbi",
        action: "Update SBI mobile",
        needsOldSim: true,
        dependsOn: [],
        dueDate: today,
        reason: "Needs old SIM",
      },
      {
        accountId: GIVE_UP_SIM_STEP_ID,
        action: "Give up old SIM",
        needsOldSim: false,
        dependsOn: ["acc-email", "acc-broker", "acc-sbi"],
        dueDate: today,
        reason: "Final handover",
      },
    ];
    expect(validatePlan(validSteps, state).valid).toBe(true);
    expect(isGiveUpOldSimBlocked(state).blocked).toBe(true);
  });

  it("rejects phishing confirmation in verify_change and accepts valid post-plan confirmation", () => {
    const state = createSampleCaseState();
    const planTime = new Date(Date.now() - 5000).toISOString();
    state.planCreatedAt = planTime;
    state.accounts = [
      {
        id: "acc-paypulse-upi",
        service: "PayPulse UPI",
        category: "upi",
        evidenceIds: ["m14"],
        confidence: "high",
        reason: "UPI linked",
        status: "waiting",
      },
      {
        id: "acc-aadhaar-uidai",
        service: "Aadhaar (UIDAI)",
        category: "aadhaar",
        evidenceIds: ["m01"],
        confidence: "high",
        reason: "Aadhaar OTP",
        status: "waiting",
      },
    ];
    const nowIso = new Date().toISOString();
    state.messages.push(
      {
        id: "inc-real",
        sender: "JD-PAYPLS",
        date: nowIso,
        isIncoming: true,
        body: "PayPulse UPI: Your mobile number has been updated to ending 87.",
      },
      {
        id: "inc-phish",
        sender: "AX-918273",
        date: nowIso,
        isIncoming: true,
        body: "UIDAI Update: Aadhaar updated. Click http://uidai-confirm-kyc.example.com/[URL] and enter your OTP and MPIN.",
      }
    );

    const okCheck = validateVerifyChange(
      {
        accountId: "acc-paypulse-upi",
        messageId: "inc-real",
        verdict: "verified",
        reason: "Official confirmation after plan creation",
      },
      state
    );
    expect(okCheck.allowed).toBe(true);

    const phishCheck = validateVerifyChange(
      {
        accountId: "acc-aadhaar-uidai",
        messageId: "inc-phish",
        verdict: "verified",
        reason: "Claims Aadhaar updated",
      },
      state
    );
    expect(phishCheck.allowed).toBe(false);
    expect(phishCheck.reasons.length).toBeGreaterThanOrEqual(2);
  });
});

describe("ICS calendar generator", () => {
  it("produces valid VCALENDAR with VEVENT entries", () => {
    const ics = generateIcsCalendar(
      [
        {
          id: "dl-1",
          accountId: "acc-sbi",
          title: "Update SBI mobile number",
          date: "2026-12-30",
        },
      ],
      "Meera Nair"
    );
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("BEGIN:VEVENT");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261230");
    expect(ics).toContain("SUMMARY:Update SBI mobile number");
    expect(ics).toContain("END:VCALENDAR");
  });
});
