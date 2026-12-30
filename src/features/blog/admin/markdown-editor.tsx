"use client";

import { useRef, useState } from "react";
import {
  Bold,
  Code,
  Heading2,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Quote,
  SquareCode,
} from "lucide-react";
import { FormMessage } from "@/components/ui/field";
import { readingTime } from "@/lib/format";
import { PostMarkdown } from "@/features/blog/post-markdown";
import {
  ACCEPTED_IMAGES,
  imageFrom,
  useImageUpload,
} from "@/features/blog/admin/use-image-upload";
import {
  imageMarkdown,
  insertBlock,
  prefixLines,
  wordCount,
  wrap,
  type Edit,
} from "@/features/blog/admin/markdown-actions";
import { cn } from "@/lib/utils";

type Tab = "write" | "preview";

const tool =
  "rounded-sm p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40";

/** Markdown body with a small toolbar, live preview, and image upload by button, paste or drop. */
export function MarkdownEditor({
  value,
  onChange,
  error,
}: Readonly<{
  value: string;
  onChange: (value: string) => void;
  error?: string;
}>) {
  const area = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<Tab>("write");
  const { upload, uploading, error: uploadError } = useImageUpload("blog");

  function apply(make: (text: string, start: number, end: number) => Edit) {
    const el = area.current;
    if (!el) return;
    const edit = make(el.value, el.selectionStart, el.selectionEnd);
    onChange(edit.text);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(edit.start, edit.end);
    });
  }

  async function addImage(image: File | null | undefined) {
    if (!image) return;
    const url = await upload(image);
    if (url)
      apply((t, s, e) => insertBlock(t, s, e, imageMarkdown(url, image.name)));
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    const mod = event.metaKey || event.ctrlKey;
    if (mod && event.key === "b") {
      event.preventDefault();
      apply((t, s, e) => wrap(t, s, e, "**"));
    } else if (mod && event.key === "i") {
      event.preventDefault();
      apply((t, s, e) => wrap(t, s, e, "_"));
    } else if (mod && event.key === "k") {
      event.preventDefault();
      apply((t, s, e) => wrap(t, s, e, "[", "](https://)", "link text"));
    } else if (event.key === "Tab" && !event.shiftKey) {
      event.preventDefault();
      apply((t, s, e) => wrap(t, s, e, "  ", "", ""));
    }
  }

  const tools: Array<{
    label: string;
    icon: React.ReactNode;
    run: () => void;
  }> = [
    {
      label: "Heading",
      icon: <Heading2 />,
      run: () => apply((t, s, e) => prefixLines(t, s, e, "## ")),
    },
    {
      label: "Bold (⌘B)",
      icon: <Bold />,
      run: () => apply((t, s, e) => wrap(t, s, e, "**")),
    },
    {
      label: "Italic (⌘I)",
      icon: <Italic />,
      run: () => apply((t, s, e) => wrap(t, s, e, "_")),
    },
    {
      label: "Inline code",
      icon: <Code />,
      run: () => apply((t, s, e) => wrap(t, s, e, "`", "`", "code")),
    },
    {
      label: "Link (⌘K)",
      icon: <Link2 />,
      run: () =>
        apply((t, s, e) => wrap(t, s, e, "[", "](https://)", "link text")),
    },
    {
      label: "Quote",
      icon: <Quote />,
      run: () => apply((t, s, e) => prefixLines(t, s, e, "> ")),
    },
    {
      label: "Bulleted list",
      icon: <List />,
      run: () => apply((t, s, e) => prefixLines(t, s, e, "- ")),
    },
    {
      label: "Numbered list",
      icon: <ListOrdered />,
      run: () => apply((t, s, e) => prefixLines(t, s, e, (i) => `${i + 1}. `)),
    },
    {
      label: "Code block",
      icon: <SquareCode />,
      run: () =>
        apply((t, s, e) =>
          insertBlock(
            t,
            s,
            e,
            "```sql\n" + (t.slice(s, e) || "SELECT 1;") + "\n```",
          ),
        ),
    },
  ];

  const words = wordCount(value);

  return (
    <div className="rounded-sm border border-border">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-2 py-1">
        <div className="flex gap-3 font-mono text-[12px]" role="tablist">
          {(["write", "preview"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={cn(
                "px-1 py-1",
                tab === t
                  ? "text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t}
            </button>
          ))}
        </div>
        {tab === "write" && (
          <div className="flex flex-wrap items-center [&_svg]:h-3.5 [&_svg]:w-3.5">
            {tools.map((t) => (
              <button
                key={t.label}
                type="button"
                title={t.label}
                aria-label={t.label}
                onClick={t.run}
                className={tool}
              >
                {t.icon}
              </button>
            ))}
            <button
              type="button"
              title="Upload image"
              aria-label="Upload image"
              disabled={uploading}
              onClick={() => file.current?.click()}
              className={tool}
            >
              <ImagePlus />
            </button>
          </div>
        )}
      </div>

      {tab === "write" ? (
        <textarea
          ref={area}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKeyDown}
          onPaste={(e) => {
            const image = imageFrom(e.clipboardData);
            if (image) {
              e.preventDefault();
              void addImage(image);
            }
          }}
          onDrop={(e) => {
            const image = imageFrom(e.dataTransfer);
            if (image) {
              e.preventDefault();
              void addImage(image);
            }
          }}
          aria-label="Post content (Markdown)"
          aria-invalid={Boolean(error)}
          spellCheck
          placeholder={
            "Write in Markdown. Paste or drop images to upload them.\n\n## A heading\n\nSome **bold** text and `code`."
          }
          className="block min-h-[28rem] w-full resize-y bg-transparent px-4 py-3 font-mono text-[13px] leading-relaxed text-foreground outline-none placeholder:text-muted-foreground/60"
        />
      ) : (
        <div className="min-h-[28rem] px-5 py-2">
          {value.trim() ? (
            <PostMarkdown content={value} />
          ) : (
            <p className="py-6 font-mono text-[12px] text-muted-foreground">
              nothing to preview yet
            </p>
          )}
        </div>
      )}

      <div className="flex items-center justify-between border-t border-border px-3 py-1.5 font-mono text-[11px] text-muted-foreground">
        <span>
          {uploading ? "uploading image…" : "markdown · paste or drop images"}
        </span>
        <span>
          {words} words · {readingTime(value)} read
        </span>
      </div>
      <input
        ref={file}
        type="file"
        accept={ACCEPTED_IMAGES}
        className="hidden"
        onChange={(e) => {
          void addImage(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <FormMessage className="px-3 pb-2">{uploadError ?? error}</FormMessage>
    </div>
  );
}
