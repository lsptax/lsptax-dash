/** Display helpers for the audit trail and the client requests queue. */

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

/** "5 minutes ago", "yesterday", "3 weeks ago". */
export function formatRelative(iso: string, now = Date.now()) {
  const seconds = (new Date(iso).getTime() - now) / 1000;
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Group heading for a timeline: "Today", "Yesterday", or the date. */
export function dayLabel(iso: string, now = new Date()) {
  const date = new Date(iso);
  const days = Math.round((startOfDay(now) - startOfDay(date)) / (24 * 3600 * 1000));
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return date.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

export function dayKey(iso: string) {
  const date = new Date(iso);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/**
 * Where a change came from, in words. Raw sources are HTTP routes ("PUT /action/edit-property"),
 * "client-change-request:12", "script:name.js", "webhook:brevo", or a database application name.
 */
export function sourceLabel(source: string | null): string | null {
  if (!source) return null;
  const request = /^client-change-request:(\d+)$/.exec(source);
  if (request) return `Approved client request #${request[1]}`;
  const script = /^script:(.+)$/.exec(source);
  if (script) return `Script ${script[1]}`;
  if (source === "webhook:docusign") return "DocuSign update";
  if (source === "webhook:brevo") return "Email delivery update";
  if (source === "public:add-prospect") return "Website form";
  if (/^\S+ \/csv\//.test(source)) return "CSV import";
  if (/^\S+ \/client\//.test(source)) return "Client portal";
  if (/^\S+ \/(action|api|invoice|report)\//.test(source)) return "Staff portal";
  if (source === "api") return "Server";
  return source;
}
