"use client";

import { useEffect, useState } from "react";
import { Check, Link2, Mail, Share2 } from "lucide-react";
import { toast } from "sonner";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

interface Target {
  name: string;
  href: (url: string, title: string) => string;
}

// Plain share links: no third-party scripts, nothing loads until the reader clicks.
const TARGETS: Target[] = [
  { name: "X", href: (u, t) => `https://x.com/intent/post?url=${u}&text=${t}` },
  {
    name: "LinkedIn",
    href: (u) => `https://www.linkedin.com/sharing/share-offsite/?url=${u}`,
  },
  {
    name: "Facebook",
    href: (u) => `https://www.facebook.com/sharer/sharer.php?u=${u}`,
  },
  {
    name: "Reddit",
    href: (u, t) => `https://www.reddit.com/submit?url=${u}&title=${t}`,
  },
  {
    name: "Hacker News",
    href: (u, t) => `https://news.ycombinator.com/submitlink?u=${u}&t=${t}`,
  },
];

const item =
  "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-[12px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";

export function ShareMenu({
  title,
  path,
}: Readonly<{ title: string; path: string }>) {
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [canNativeShare, setCanNativeShare] = useState(false);

  useEffect(() => {
    setUrl(new URL(path, window.location.origin).toString());
    setCanNativeShare(typeof navigator.share === "function");
  }, [path]);

  async function copy() {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    toast.success("Link copied");
    window.setTimeout(() => setCopied(false), 1500);
  }

  async function nativeShare() {
    try {
      await navigator.share({ title, url });
    } catch {
      // The reader closed the share sheet.
    }
  }

  const u = encodeURIComponent(url);
  const t = encodeURIComponent(title);

  return (
    <Popover>
      <PopoverTrigger className="hit-area inline-flex items-center gap-1.5 font-mono text-[12px] text-muted-foreground transition-colors hover:text-foreground">
        <Share2 className="h-4 w-4" /> share
      </PopoverTrigger>
      <PopoverContent align="end" className="w-52 p-1.5">
        <button type="button" onClick={copy} className={item}>
          {copied ? (
            <Check className="h-3.5 w-3.5" />
          ) : (
            <Link2 className="h-3.5 w-3.5" />
          )}{" "}
          Copy link
        </button>
        {canNativeShare && (
          <button type="button" onClick={nativeShare} className={item}>
            <Share2 className="h-3.5 w-3.5" /> Share via…
          </button>
        )}
        <div className="my-1 border-t border-dashed border-border" />
        {TARGETS.map((target) => (
          <a
            key={target.name}
            href={target.href(u, t)}
            target="_blank"
            rel="noopener noreferrer"
            className={item}
          >
            <span className="w-3.5 text-center font-mono text-[10px]">↗</span>{" "}
            {target.name}
          </a>
        ))}
        <a href={`mailto:?subject=${t}&body=${u}`} className={item}>
          <Mail className="h-3.5 w-3.5" /> Email
        </a>
      </PopoverContent>
    </Popover>
  );
}
