"use client";

// PF-21: a shell prompt pinned to the bottom of every public page.
// "/" focuses it, Ctrl+` toggles it, Esc closes the output, Tab completes, ↑/↓ walks history.

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, TerminalSquare } from "lucide-react";
import { useAuth } from "@/features/auth/auth-context";
import { cn } from "@/lib/utils";
import {
  complete,
  cwdFor,
  findCommand,
  tokenize,
  type CommandContext,
  type Line,
  type Openable,
} from "@/features/terminal/commands";

const HISTORY_KEY = "wsh_history";
const MAX_LINES = 400;

const lineClass: Record<Line["kind"], string> = {
  cmd: "text-foreground",
  out: "text-foreground/85",
  muted: "text-muted-foreground",
  err: "text-destructive",
  ok: "text-live",
};

function loadHistory(): string[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string").slice(-100) : [];
  } catch {
    return [];
  }
}

/** In-page links on the current page change the hash (so listeners react); others use the router. */
function useNavigate() {
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  return useCallback(
    (href: string) => {
      const [path, hash] = href.split("#");
      if (hash !== undefined && (path === "" || path === pathname)) {
        window.location.hash = hash;
        return;
      }
      router.push(href);
    },
    [pathname, router],
  );
}

/** The command line pinned to the bottom of every public page; `actions` render on its right. */
export function SiteTerminal({ actions }: Readonly<{ actions?: React.ReactNode }>) {
  const pathname = usePathname() ?? "/";
  const navigate = useNavigate();
  const { theme, setTheme } = useTheme();
  const { user } = useAuth();

  const [input, setInput] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [hint, setHint] = useState<string[]>([]);

  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const startedAt = useRef(Date.now());
  const lastListing = useRef<Openable[]>([]);

  useEffect(() => setHistory(loadHistory()), []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [lines, open]);

  // Global keys: "/" focuses (unless typing elsewhere), Ctrl+` toggles.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target?.closest("input, textarea, [contenteditable=true], select");
      if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        inputRef.current?.focus();
      } else if (e.key === "`" && e.ctrlKey) {
        e.preventDefault();
        setOpen((v) => !v);
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const prompt = `${user?.username ?? "guest"}@wannasingh:${cwdFor(pathname)}$`;

  const run = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      setHint([]);
      setCursor(null);
      if (!text) return;

      const nextHistory = [...history.filter((h) => h !== text), text].slice(-100);
      setHistory(nextHistory);
      try {
        window.localStorage.setItem(HISTORY_KEY, JSON.stringify(nextHistory));
      } catch {
        /* private mode: history stays in memory */
      }

      const echo: Line = { kind: "cmd", text: `${prompt} ${text}` };
      const [name = "", ...args] = tokenize(text);
      const command = findCommand(name);
      setOpen(true);

      if (!command) {
        const notFound: Line = { kind: "err", text: `${name}: command not found — type help` };
        setLines((prev) => [...prev, echo, notFound].slice(-MAX_LINES));
        return;
      }

      let cleared = false;
      const ctx: CommandContext = {
        pathname,
        user,
        theme,
        startedAt: startedAt.current,
        history: nextHistory,
        navigate,
        setTheme,
        clear: () => {
          cleared = true;
          setLines([]);
        },
        close: () => setOpen(false),
        remember: (items) => {
          lastListing.current = items;
        },
        recall: () => lastListing.current,
      };

      setBusy(true);
      try {
        const output = await command.run(args, ctx);
        if (!cleared) setLines((prev) => [...prev, echo, ...output].slice(-MAX_LINES));
      } catch (e) {
        const failure: Line = { kind: "err", text: e instanceof Error ? e.message : "error" };
        setLines((prev) => [...prev, echo, failure].slice(-MAX_LINES));
      } finally {
        setBusy(false);
      }
    },
    [history, navigate, pathname, prompt, setTheme, theme, user],
  );

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const value = input;
      setInput("");
      void run(value);
    } else if (e.key === "Tab") {
      e.preventDefault();
      const options = complete(input);
      if (options.length === 1) {
        const parts = input.split(/\s+/);
        parts[parts.length - 1] = options[0] ?? "";
        setInput(`${parts.join(" ")}${parts.length === 1 ? " " : ""}`);
        setHint([]);
      } else {
        setHint(options);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (history.length === 0) return;
      const next = cursor === null ? history.length - 1 : Math.max(0, cursor - 1);
      setCursor(next);
      setInput(history[next] ?? "");
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (cursor === null) return;
      const next = cursor + 1;
      if (next >= history.length) {
        setCursor(null);
        setInput("");
      } else {
        setCursor(next);
        setInput(history[next] ?? "");
      }
    } else if (e.key === "Escape") {
      setOpen(false);
      inputRef.current?.blur();
    } else if (e.key === "l" && e.ctrlKey) {
      e.preventDefault();
      setLines([]);
    }
  };

  return (
    <div className="sticky bottom-0 z-30 mt-auto border-t border-border bg-background/90 font-mono text-[12px] backdrop-blur-md supports-[backdrop-filter]:bg-background/75">
      {open && (
        <div ref={scrollRef} className="max-h-[42vh] overflow-y-auto px-4 pb-1 pt-3 sm:px-6">
          {lines.length === 0 && <p className="text-muted-foreground">Type help to see what you can do here.</p>}
          {lines.map((line, i) =>
            line.href ? (
              <Link
                key={i}
                href={line.href}
                className={cn("block whitespace-pre-wrap break-words hover:underline", lineClass[line.kind])}
              >
                {line.text}
              </Link>
            ) : (
              <p key={i} className={cn("whitespace-pre-wrap break-words", lineClass[line.kind])}>
                {line.text || "\u00a0"}
              </p>
            ),
          )}
        </div>
      )}
      {hint.length > 0 && <p className="px-4 pb-1 text-muted-foreground sm:px-6">{hint.join("   ")}</p>}
      <div className="flex h-11 items-center gap-2 px-4 sm:px-6">
        <TerminalSquare className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <label htmlFor="site-terminal" className="hidden shrink-0 text-live sm:inline">
          {prompt}
        </label>
        <input
          id="site-terminal"
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          onFocus={() => lines.length > 0 && setOpen(true)}
          placeholder="type help · press / to focus"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-label="Site terminal"
          className="-my-2 min-w-0 flex-1 bg-transparent py-2 text-foreground caret-live outline-none placeholder:text-muted-foreground/60"
        />
        {busy && <span className="cursor-blink text-muted-foreground">▍</span>}
        {lines.length > 0 && (
          <button
            onClick={() => setOpen((v) => !v)}
            aria-label={open ? "Hide output" : "Show output"}
            className="text-muted-foreground hover:text-foreground"
          >
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", !open && "rotate-180")} />
          </button>
        )}
        {actions && <div className="flex shrink-0 items-center gap-0.5 border-l border-border pl-2 font-sans">{actions}</div>}
      </div>
    </div>
  );
}
