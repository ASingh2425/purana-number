import type { SmsMessage } from "./types";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export class ParseFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ParseFileError";
  }
}

export function validateFileSize(byteLength: number): void {
  if (byteLength > MAX_UPLOAD_BYTES) {
    throw new ParseFileError(
      `File exceeds the 10 MB limit (${(byteLength / (1024 * 1024)).toFixed(1)} MB). Please trim or export a smaller date range.`
    );
  }
}

function normalizeIsoDate(raw: string | null | undefined): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return new Date().toISOString();

  // Epoch milliseconds (SMS Backup & Restore)
  if (/^\d{12,14}$/.test(trimmed)) {
    const ms = Number(trimmed);
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString();
  }

  return new Date().toISOString();
}

/**
 * Parses "SMS Backup & Restore" XML in the browser.
 * Explicitly rejects DOCTYPE/ENTITY declarations to block XXE attacks.
 */
export function parseSmsBackupXml(xmlText: string): SmsMessage[] {
  if (!xmlText.trim()) {
    throw new ParseFileError("The XML file is empty.");
  }

  // Strictly block XML external entities / DTDs
  if (/<!DOCTYPE\b|<!ENTITY\b/i.test(xmlText)) {
    throw new ParseFileError(
      "XML external entities (DOCTYPE/ENTITY) are not allowed for security."
    );
  }

  if (typeof DOMParser === "undefined") {
    throw new ParseFileError("XML parser is only available in browser environments.");
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, "application/xml");
  const parseErr = doc.querySelector("parsererror");
  if (parseErr) {
    throw new ParseFileError(
      "Malformed XML file. Please upload a valid SMS Backup & Restore XML export."
    );
  }

  const smsNodes = Array.from(doc.querySelectorAll("sms"));
  if (smsNodes.length === 0) {
    throw new ParseFileError("No <sms> entries found in the XML file.");
  }

  const results: SmsMessage[] = [];
  smsNodes.forEach((node, idx) => {
    const type = node.getAttribute("type");
    // type="2" is outgoing sent SMS; keep incoming ("1") or unspecified
    if (type === "2") return;

    const sender = (
      node.getAttribute("address") ||
      node.getAttribute("contact_name") ||
      ""
    ).trim();
    const body = (node.getAttribute("body") || "").trim();
    const rawDate =
      node.getAttribute("date") || node.getAttribute("readable_date");

    if (!sender || !body) return;

    results.push({
      id: `xml-${idx + 1}`,
      sender,
      date: normalizeIsoDate(rawDate),
      body,
    });
  });

  if (results.length === 0) {
    throw new ParseFileError("No readable incoming SMS messages found in XML.");
  }

  return results;
}

function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i += 1) {
    const ch = csvText[i];
    const next = csvText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i += 1;
    } else if (ch === "\n" || ch === "\r") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (inQuotes) {
    throw new ParseFileError("Malformed CSV: unclosed quoted field.");
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

/**
 * Parses CSV with sender, date, body columns.
 */
export function parseSmsCsv(csvText: string): SmsMessage[] {
  if (!csvText.trim()) {
    throw new ParseFileError("The CSV file is empty.");
  }

  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    throw new ParseFileError(
      "CSV must include a header row (sender, date, body) and at least one message."
    );
  }

  const headerRow = rows[0]!.map((h) => h.trim().toLowerCase());
  const senderIdx = headerRow.findIndex((h) =>
    ["sender", "from", "address"].includes(h)
  );
  const dateIdx = headerRow.findIndex((h) =>
    ["date", "timestamp", "time"].includes(h)
  );
  const bodyIdx = headerRow.findIndex((h) =>
    ["body", "message", "text", "sms"].includes(h)
  );

  if (senderIdx === -1 || dateIdx === -1 || bodyIdx === -1) {
    throw new ParseFileError(
      "CSV header must include 'sender', 'date', and 'body' columns."
    );
  }

  const results: SmsMessage[] = [];
  for (let i = 1; i < rows.length; i += 1) {
    const r = rows[i]!;
    const sender = (r[senderIdx] || "").trim();
    const dateRaw = (r[dateIdx] || "").trim();
    const body = (r[bodyIdx] || "").trim();
    if (!sender || !body) continue;

    results.push({
      id: `csv-${i}`,
      sender,
      date: normalizeIsoDate(dateRaw),
      body,
    });
  }

  if (results.length === 0) {
    throw new ParseFileError("No valid message rows found in CSV.");
  }

  return results;
}

/**
 * Parses pasted text, one message per line: date | sender | message
 */
export function parsePastedLines(text: string): SmsMessage[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    throw new ParseFileError("No messages found. Paste one per line: date | sender | message.");
  }

  const results: SmsMessage[] = [];
  const badLines: number[] = [];

  lines.forEach((line, idx) => {
    const parts = line.split("|");
    if (parts.length < 3) {
      badLines.push(idx + 1);
      return;
    }
    const dateRaw = parts[0]!.trim();
    const sender = parts[1]!.trim();
    const body = parts.slice(2).join("|").trim();
    if (!sender || !body) {
      badLines.push(idx + 1);
      return;
    }

    results.push({
      id: `txt-${idx + 1}`,
      sender,
      date: normalizeIsoDate(dateRaw),
      body,
    });
  });

  if (results.length === 0) {
    throw new ParseFileError(
      `Could not parse pasted text. Use format: date | sender | message (line ${badLines[0] ?? 1}).`
    );
  }

  return results;
}

export function parseUploadedFile(
  fileName: string,
  content: string,
  byteLength: number
): SmsMessage[] {
  validateFileSize(byteLength);
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".xml") || content.trim().startsWith("<")) {
    return parseSmsBackupXml(content);
  }
  if (lower.endsWith(".csv")) {
    return parseSmsCsv(content);
  }
  return parsePastedLines(content);
}
