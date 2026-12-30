import { describe, it, expect } from "vitest";
import {
  imageMarkdown,
  insertBlock,
  prefixLines,
  wordCount,
  wrap,
} from "@/features/blog/admin/markdown-actions";
import { precheckImage } from "@/features/blog/admin/use-image-upload";

describe("markdown actions", () => {
  it("wraps the selection, or a selected placeholder", () => {
    expect(wrap("say hi now", 4, 6, "**")).toEqual({
      text: "say **hi** now",
      start: 6,
      end: 8,
    });
    expect(wrap("", 0, 0, "`", "`", "code")).toEqual({
      text: "`code`",
      start: 1,
      end: 5,
    });
  });

  it("prefixes every touched line", () => {
    expect(prefixLines("a\nb\nc", 0, 3, "- ").text).toBe("- a\n- b\nc");
    expect(prefixLines("x\ny", 0, 3, (i) => `${i + 1}. `).text).toBe(
      "1. x\n2. y",
    );
  });

  it("puts blocks on their own paragraph", () => {
    const edit = insertBlock("intro", 5, 5, "![a](/media/x.png)");
    expect(edit.text).toBe("intro\n\n![a](/media/x.png)\n");
    expect(insertBlock("", 0, 0, "B").text).toBe("B\n");
  });

  it("builds image markdown and counts words", () => {
    expect(imageMarkdown("/media/a.png", "galera-flow_control.png")).toBe(
      "![galera flow control](/media/a.png)",
    );
    expect(wordCount("  one two\nthree ")).toBe(3);
  });
});

describe("precheckImage", () => {
  const file = (type: string, size: number) => ({ type, size }) as File;
  it("accepts raster images up to 10 MB and nothing else", () => {
    expect(precheckImage(file("image/webp", 1000))).toBeNull();
    expect(precheckImage(file("image/svg+xml", 10))).toMatch(/JPEG/);
    expect(precheckImage(file("image/png", 11 * 1024 * 1024))).toMatch(/10 MB/);
  });
});
