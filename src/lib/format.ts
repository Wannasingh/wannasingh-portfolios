// Shared formatting helpers. Every date/URL display in the UI goes through these.

function parse(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  // MariaDB DATETIME text ("2026-12-29 11:25:34.038782") is UTC with no zone and
  // microseconds; Date only parses ISO with milliseconds reliably.
  const sql = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(\.\d+)?$/.exec(iso);
  const date = new Date(
    sql ? `${sql[1]}T${sql[2]}${(sql[3] ?? "").slice(0, 4)}Z` : iso,
  );
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "20 December 2026" (optionally with 24h time). Empty string for bad input. */
export function formatDate(
  iso: string | null | undefined,
  withTime = false,
): string {
  const date = parse(iso);
  if (!date) return "";
  return date.toLocaleString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
  });
}

/** "20 Dec 2026" — for table cells. */
export function formatShortDate(iso: string | null | undefined): string {
  const date = parse(iso);
  return date
    ? date.toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : "";
}

/** "DEC 2026" — for stamps and compact labels. */
export function formatMonthYear(iso: string | null | undefined): string {
  const date = parse(iso);
  return date
    ? date
        .toLocaleDateString("en-GB", { month: "short", year: "numeric" })
        .toUpperCase()
    : "";
}

/** "2026", or an em dash when unknown. */
export function formatYear(iso: string | null | undefined): string {
  const date = parse(iso);
  return date ? String(date.getUTCFullYear()) : "—";
}

/** Rough reading time at 220 words per minute. */
export function readingTime(text: string | null | undefined): string {
  const words = (text ?? "").trim().split(/\s+/).filter(Boolean).length;
  return words === 0 ? "—" : `${Math.max(1, Math.round(words / 220))} min`;
}

/** Two-digit index: 1 → "01". */
export function padIndex(n: number): string {
  return String(n).padStart(2, "0");
}

/** True for an absolute http(s) URL (placeholders such as "#" are not links). */
export function isExternalUrl(url: string | null | undefined): url is string {
  return Boolean(url && /^https?:\/\//.test(url));
}

/** "https://github.com/x" → "github.com/x". */
export function stripScheme(url: string): string {
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

const RELATIVE_STEPS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ["year", 31_536_000],
  ["month", 2_592_000],
  ["week", 604_800],
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
];

/** "3 hours ago", "yesterday", "just now". `now` is injectable for tests. */
export function formatRelative(
  iso: string | null | undefined,
  now: Date = new Date(),
): string {
  const date = parse(iso);
  if (!date) return "";
  const seconds = Math.round((date.getTime() - now.getTime()) / 1000);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [unit, size] of RELATIVE_STEPS) {
    if (Math.abs(seconds) >= size)
      return rtf.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

/** "1 comment", "3 comments". */
export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** URL fragment for a heading ("Galera & you" → "galera-you"); keeps Thai and other letters. */
export function headingId(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export interface Heading {
  id: string;
  text: string;
  level: 2 | 3;
}

/** `##` and `###` headings of a Markdown body, outside code fences, with unique ids. */
export function markdownHeadings(markdown: string): Heading[] {
  const seen = new Map<string, number>();
  const headings: Heading[] = [];
  let fenced = false;
  for (const line of markdown.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (fenced) continue;
    const match = /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) continue;
    const text = match[2].replace(/[*_`~]|\[([^\]]*)\]\([^)]*\)/g, "$1").trim();
    const base = headingId(text) || "section";
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    headings.push({
      id: n === 0 ? base : `${base}-${n}`,
      text,
      level: match[1].length === 3 ? 3 : 2,
    });
  }
  return headings;
}

