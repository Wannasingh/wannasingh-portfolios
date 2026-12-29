// Pure text edits for the Markdown editor's toolbar. Each returns the new text and the
// selection to restore, so they are easy to test and to undo-friendly in the textarea.

export interface Edit {
  text: string;
  start: number;
  end: number;
}

/** `**selection**`; with nothing selected inserts `**placeholder**` and selects the placeholder. */
export function wrap(
  text: string,
  start: number,
  end: number,
  before: string,
  after = before,
  placeholder = "text",
): Edit {
  const selected = text.slice(start, end) || placeholder;
  const next =
    text.slice(0, start) + before + selected + after + text.slice(end);
  const from = start + before.length;
  return { text: next, start: from, end: from + selected.length };
}

/** Puts `prefix` at the start of every line the selection touches (headings, lists, quotes). */
export function prefixLines(
  text: string,
  start: number,
  end: number,
  prefix: string | ((i: number) => string),
): Edit {
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const lineEndIdx = text.indexOf("\n", end);
  const lineEnd = lineEndIdx === -1 ? text.length : lineEndIdx;
  const lines = text.slice(lineStart, lineEnd).split("\n");
  const changed = lines
    .map((line, i) => (typeof prefix === "string" ? prefix : prefix(i)) + line)
    .join("\n");
  const next = text.slice(0, lineStart) + changed + text.slice(lineEnd);
  return { text: next, start: lineStart, end: lineStart + changed.length };
}

/** Inserts a block on its own lines at the cursor (images, code fences). */
export function insertBlock(
  text: string,
  start: number,
  end: number,
  block: string,
): Edit {
  const before = text.slice(0, start);
  const after = text.slice(end);
  const lead =
    before.length === 0 || before.endsWith("\n\n")
      ? ""
      : before.endsWith("\n")
        ? "\n"
        : "\n\n";
  const trail = after.startsWith("\n") ? "" : "\n";
  const next = before + lead + block + trail + after;
  const cursor = before.length + lead.length + block.length;
  return { text: next, start: cursor, end: cursor };
}

/** `![alt](url)` with a readable alt from the file name. */
export function imageMarkdown(url: string, fileName = ""): string {
  const alt = fileName
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[-_]+/g, " ")
    .replace(/[[\]]/g, "")
    .trim();
  return `![${alt}](${url})`;
}

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}
