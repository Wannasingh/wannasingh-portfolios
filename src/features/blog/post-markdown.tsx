"use client";

// Post body. react-markdown renders no raw HTML and drops unsafe URLs (javascript: etc.),
// so post content can never inject script into the page.

import { useState } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy } from "lucide-react";
import { resolveImageUrl } from "@/app/lib/storage-utils";
import { TextLink } from "@/components/ui/text-link";

function CodeBlock({ children }: Readonly<{ children?: React.ReactNode }>) {
  const [copied, setCopied] = useState(false);
  const [node, setNode] = useState<HTMLPreElement | null>(null);

  async function copy() {
    if (!node) return;
    await navigator.clipboard.writeText(node.innerText.replace(/\n$/, ""));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="group relative my-6">
      <pre
        ref={setNode}
        className="overflow-x-auto rounded-sm border border-border bg-muted/40 px-4 py-3 font-mono text-[12px] leading-relaxed text-foreground"
      >
        {children}
      </pre>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? "Copied" : "Copy code"}
        className="absolute right-2 top-2 rounded-sm border border-border bg-background/80 p-1.5 text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
      >
        {copied ? (
          <Check className="h-3.5 w-3.5" />
        ) : (
          <Copy className="h-3.5 w-3.5" />
        )}
      </button>
    </div>
  );
}

const components: Components = {
  h1: ({ children }) => (
    <h2 className="mb-4 mt-12 text-[20px] font-normal text-foreground">
      {children}
    </h2>
  ),
  h2: ({ children }) => (
    <h2 className="mb-4 mt-12 text-[18px] font-normal text-foreground">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mb-3 mt-10 text-[15px] font-medium text-foreground">
      {children}
    </h3>
  ),
  h4: ({ children }) => (
    <h4 className="mb-3 mt-8 font-medium text-foreground">{children}</h4>
  ),
  p: ({ children }) => <p className="my-5 leading-[1.8]">{children}</p>,
  a: ({ href, children }) => (
    <TextLink href={href ?? "#"} className="text-foreground">
      {children}
    </TextLink>
  ),
  ul: ({ children }) => (
    <ul className="my-5 list-disc space-y-2 pl-5 marker:text-muted-foreground">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="my-5 list-decimal space-y-2 pl-5 marker:text-muted-foreground">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="leading-[1.7]">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-6 border-l-2 border-foreground/40 pl-4 text-muted-foreground">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-10 border-dashed border-border" />,
  strong: ({ children }) => (
    <strong className="font-medium text-foreground">{children}</strong>
  ),
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  code: ({ className, children }) =>
    className ? (
      <code className={className}>{children}</code>
    ) : (
      <code className="rounded-sm bg-muted px-1 py-0.5 font-mono text-[12px] text-foreground">
        {children}
      </code>
    ),
  // GFM (remark-gfm): tables scroll sideways on phones instead of widening the page.
  table: ({ children }) => (
    <div className="my-6 overflow-x-auto rounded-sm border border-border">
      <table className="w-full border-collapse text-left text-[13px]">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-muted/40">{children}</thead>,
  th: ({ children, style }) => (
    <th
      style={style}
      className="whitespace-nowrap border-b border-border px-3 py-2 font-mono text-[11px] font-normal uppercase tracking-wider text-muted-foreground"
    >
      {children}
    </th>
  ),
  td: ({ children, style }) => (
    <td
      style={style}
      className="border-b border-dashed border-border/60 px-3 py-2 align-top"
    >
      {children}
    </td>
  ),
  del: ({ children }) => (
    <del className="text-muted-foreground">{children}</del>
  ),
  input: ({ checked }) => (
    <input
      type="checkbox"
      checked={checked ?? false}
      readOnly
      disabled
      className="mr-2 h-3.5 w-3.5 translate-y-0.5 accent-foreground"
    />
  ),
  img: ({ src, alt }) =>
    typeof src === "string" ? (
      // eslint-disable-next-line @next/next/no-img-element -- post images come from any allowed host
      <img
        src={resolveImageUrl(src)}
        alt={alt ?? ""}
        loading="lazy"
        className="my-8 w-full rounded-sm border border-border"
      />
    ) : null,
};

export function PostMarkdown({ content }: Readonly<{ content: string }>) {
  return (
    <div className="text-[14px] text-foreground/85">
      <Markdown remarkPlugins={[remarkGfm]} components={components}>
        {content}
      </Markdown>
    </div>
  );
}
