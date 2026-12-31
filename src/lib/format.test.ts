import { describe, it, expect } from "vitest";
import {
  formatDate,
  formatShortDate,
  headingId,
  markdownHeadings,
  stripInlineMarkdown,
  trimTrailing,
} from "./format";

describe("date formatting", () => {
  it("reads MariaDB DATETIME text with microseconds as UTC", () => {
    expect(formatShortDate("2026-12-29 11:25:34.038782")).toBe("29 Dec 2026");
    expect(formatDate("2026-12-29 00:00:00")).toBe(
      formatDate("2026-12-29T00:00:00Z"),
    );
  });

  it("still reads ISO strings and rejects junk", () => {
    expect(formatShortDate("2026-12-20T08:00:00Z")).toBe("20 Dec 2026");
    expect(formatShortDate("not a date")).toBe("");
    expect(formatShortDate(null)).toBe("");
  });
});

describe("text helpers without backtracking regexes (PF-36)", () => {
  it("trims only trailing characters", () => {
    expect(trimTrailing("http://api:8080///", "/")).toBe("http://api:8080");
    expect(trimTrailing("///", "/")).toBe("");
    expect(trimTrailing("/a/b", "/")).toBe("/a/b");
  });

  it("strips inline Markdown and keeps link text", () => {
    expect(stripInlineMarkdown("**Galera** & `you`")).toBe("Galera & you");
    expect(stripInlineMarkdown("see [the docs](https://x.dev/a) now")).toBe("see the docs now");
    expect(stripInlineMarkdown("[not a link] (x)")).toBe("[not a link] (x)");
  });

  it("stays fast on a line full of unmatched brackets", () => {
    const evil = "[".repeat(20000) + "](";
    const started = performance.now();
    stripInlineMarkdown(evil);
    headingId(`## ${"-".repeat(20000)}x`);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("reads ATX headings like before", () => {
    const md = ["# One", "## Two ##", "### Three *bold*", "#### Four", "##NoSpace", "```", "## In code", "```", "##   Spaced   "].join("\n");
    expect(markdownHeadings(md)).toEqual([
      { id: "one", text: "One", level: 2 },
      { id: "two", text: "Two", level: 2 },
      { id: "three-bold", text: "Three bold", level: 3 },
      { id: "spaced", text: "Spaced", level: 2 },
    ]);
  });

  it("builds heading ids without leading or trailing dashes", () => {
    expect(headingId("  Galera & you!  ")).toBe("galera-you");
    expect(headingId("ทดสอบ ภาษาไทย")).toBe("ทดสอบ-ภาษาไทย");
  });
});
