import { describe, it, expect } from "vitest";
import { formatDate, formatShortDate } from "./format";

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
