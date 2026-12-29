import { markdownHeadings } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Long posts (three or more headings) get a contents list linking to each section. */
export function PostContents({ content }: Readonly<{ content: string }>) {
  const headings = markdownHeadings(content);
  if (headings.length < 3) return null;
  return (
    <details open className="group mb-10 rounded-sm border border-dashed border-border p-4">
      <summary className="cursor-pointer list-none font-mono text-[11px] uppercase tracking-wider text-muted-foreground hover:text-foreground">
        Contents · {headings.length} sections
      </summary>
      <ol className="mt-3 space-y-1.5 text-[13px]">
        {headings.map((h) => (
          <li key={h.id} className={cn(h.level === 3 && "pl-4")}>
            <a href={`#${h.id}`} className="hit-area text-muted-foreground hover:text-foreground hover:underline">
              {h.text}
            </a>
          </li>
        ))}
      </ol>
    </details>
  );
}
