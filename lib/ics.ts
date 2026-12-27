import type { DeadlineItem } from "./types";

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

function formatYmdCompact(ymd: string): string {
  return ymd.replace(/-/g, "");
}

function nextDayCompact(ymd: string): string {
  const parts = ymd.split("-").map(Number);
  const d = new Date(Date.UTC(parts[0] || 2026, (parts[1] || 1) - 1, parts[2] || 1));
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

export function generateIcsCalendar(
  deadlines: DeadlineItem[],
  ownerName: string
): string {
  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Purana Number//SIM Migration Planner//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];

  deadlines.forEach((item, index) => {
    const dtStart = formatYmdCompact(item.date);
    const dtEnd = nextDayCompact(item.date);
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${escapeIcsText(item.id || `pn-${index}`)}@purana-number.local`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART;VALUE=DATE:${dtStart}`);
    lines.push(`DTEND;VALUE=DATE:${dtEnd}`);
    lines.push(`SUMMARY:${escapeIcsText(item.title)}`);
    lines.push(
      `DESCRIPTION:${escapeIcsText(
        `Purana Number migration deadline for ${ownerName} (${item.accountId}). Verify inside the official app or branch.`
      )}`
    );
    lines.push("END:VEVENT");
  });

  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}
