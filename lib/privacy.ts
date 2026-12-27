import type { MaskingStats, ParsedPreview, SmsMessage } from "./types";

const PERSONAL_SENDER_WORDS = new Set([
  "mom",
  "dad",
  "ma",
  "papa",
  "amma",
  "appa",
  "bhai",
  "didi",
  "home",
  "me",
  "unknown",
]);

/**
 * Keep Indian DLT headers (e.g., AD-UIDAI, VK-SBIINB), shortcodes (567676),
 * and alphanumeric service IDs; drop 10-digit/+91 personal phone numbers and casual names.
 */
export function isServiceLikeSender(sender: string): boolean {
  const s = sender.trim();
  if (!s) return false;

  // Personal phone numbers: +91..., 091..., 10+ digits
  const digitsOnly = s.replace(/[\s\-+()]/g, "");
  if (/^(91|0)?[6-9]\d{9}$/.test(digitsOnly) || /^\d{10,15}$/.test(digitsOnly)) {
    return false;
  }

  // Indian DLT header pattern like AD-UIDAI, VK-SBIINB, VM-HDFC, AX-918273
  if (/^[A-Za-z]{2}-[A-Za-z0-9]{3,12}$/.test(s)) {
    return true;
  }

  // Shortcodes (4-7 digits)
  if (/^\d{4,7}$/.test(s)) {
    return true;
  }

  // Casual single-word personal names
  if (PERSONAL_SENDER_WORDS.has(s.toLowerCase())) {
    return false;
  }

  // Personal full names with spaces (e.g. "Rahul Sharma") unless known service keyword
  if (
    /\s/.test(s) &&
    !/(bank|upi|pay|uidai|sbi|gov|mail|gas|portal|alert|info|care|support|service|insur|sec|mart|kart)/i.test(
      s
    )
  ) {
    return false;
  }

  // Alphanumeric service IDs without spaces (e.g. UIDAI, SBIINB, PAYPLS)
  return /^[A-Za-z0-9._-]{3,24}$/.test(s) || /(bank|upi|gov|alert|info|service)/i.test(s);
}

export interface MaskResult {
  masked: string;
  counts: {
    otps: number;
    ids: number;
    emails: number;
    phones: number;
    amounts: number;
    urls: number;
  };
}

export function maskMessageBody(body: string): MaskResult {
  const counts = {
    otps: 0,
    ids: 0,
    emails: 0,
    phones: 0,
    amounts: 0,
    urls: 0,
  };

  let text = body;

  // 1. Full URLs -> keep scheme + domain, mask path/query/hash
  text = text.replace(
    /\b(https?:\/\/)([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})(\/[^\s]*)?/gi,
    (_m, scheme: string, domain: string, path?: string) => {
      counts.urls += 1;
      return path && path.length > 1
        ? `${scheme}${domain}/[URL]`
        : `${scheme}${domain}`;
    }
  );

  // 2. Email addresses -> mask username, keep domain
  text = text.replace(
    /\b([A-Za-z0-9._%+-]+)@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g,
    (_m, _user: string, domain: string) => {
      counts.emails += 1;
      return `[EMAIL_MASKED]@${domain}`;
    }
  );

  // 3. Amounts and balances (Rs, INR, ₹, Bal)
  text = text.replace(
    /\b(?:Rs\.?|INR|₹)\s*[0-9,]+(?:\.[0-9]{1,2})?/gi,
    () => {
      counts.amounts += 1;
      return "[AMOUNT]";
    }
  );
  text = text.replace(
    /\b((?:Avl\.?\s*)?Bal(?:ance)?(?:\s*is)?\s*[:\-]?\s*)[0-9,]+(?:\.[0-9]{1,2})?/gi,
    (_m, prefix: string) => {
      counts.amounts += 1;
      return `${prefix}[AMOUNT]`;
    }
  );

  // 4. OTPs / verification codes (4-8 digits near OTP/code/pin/passcode keywords)
  text = text.replace(
    /\b((?:OTP|verification code|auth(?:entication)? code|passcode|security code|PIN|MPIN|TPIN)\s*(?:is|:|-)?\s*)(\d{4,8})\b/gi,
    (_m, prefix: string) => {
      counts.otps += 1;
      return `${prefix}[OTP]`;
    }
  );
  text = text.replace(
    /\b(\d{4,8})(\s+is your\s+(?:OTP|verification code|one[- ]time password|PIN|code))/gi,
    (_m, _code: string, suffix: string) => {
      counts.otps += 1;
      return `[OTP]${suffix}`;
    }
  );

  // 5. Aadhaar-like 12-digit numbers (keep last 4 only if spaced XXXX, else mask)
  text = text.replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, () => {
    counts.ids += 1;
    return "[AADHAAR_MASKED]";
  });

  // 6. Card numbers (16 digits)
  text = text.replace(/\b(?:\d{4}[\s-]?){3}\d{4}\b/g, () => {
    counts.ids += 1;
    return "[CARD_MASKED]";
  });

  // 7. Phone numbers (Indian +91 / 10-digit) -> preserve ONLY last 2 digits
  text = text.replace(
    /(?:\+91[\s-]?|0)?([6-9]\d{7})(\d{2})\b/g,
    (_m, _prefix: string, last2: string) => {
      counts.phones += 1;
      return `[PHONE]**${last2}`;
    }
  );

  // 8. Account numbers (9-18 digits or A/c 123456789)
  text = text.replace(
    /\b((?:A\/c|Acct|Account|Card|Policy)\s*(?:No\.?|#|:)?\s*(?:XX+|X+|\*+)?)\d{5,18}\b/gi,
    (_m, prefix: string) => {
      counts.ids += 1;
      return `${prefix}[ACCT_MASKED]`;
    }
  );
  text = text.replace(/\b\d{9,18}\b/g, () => {
    counts.ids += 1;
    return "[ACCT_MASKED]";
  });

  return { masked: text, counts };
}

export function preFilterAndMaskMessages(rawMessages: SmsMessage[]): ParsedPreview {
  const stats: MaskingStats = {
    totalRaw: rawMessages.length,
    afterPreFilter: 0,
    droppedPersonal: 0,
    maskedOtps: 0,
    maskedIds: 0,
    maskedEmails: 0,
    maskedPhones: 0,
    maskedAmounts: 0,
    maskedUrls: 0,
  };

  const kept: SmsMessage[] = [];

  for (const msg of rawMessages) {
    if (!isServiceLikeSender(msg.sender)) {
      stats.droppedPersonal += 1;
      continue;
    }

    const { masked, counts } = maskMessageBody(msg.body);
    stats.maskedOtps += counts.otps;
    stats.maskedIds += counts.ids;
    stats.maskedEmails += counts.emails;
    stats.maskedPhones += counts.phones;
    stats.maskedAmounts += counts.amounts;
    stats.maskedUrls += counts.urls;

    kept.push({
      id: msg.id,
      sender: msg.sender.trim(),
      date: msg.date,
      body: masked,
    });
  }

  stats.afterPreFilter = kept.length;

  return {
    rawCount: rawMessages.length,
    messages: kept,
    stats,
    sampleRows: kept.slice(0, 8).map((m) => ({
      sender: m.sender,
      date: m.date,
      maskedBody: m.body,
    })),
  };
}
