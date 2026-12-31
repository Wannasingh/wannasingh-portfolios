// PF-21: commands for the site terminal. Everything is read-only and runs in the browser:
// it navigates, lists and searches public content, or changes the theme. Nothing here can write.

import { blogApi } from "@/lib/api/endpoints";
import { listProjects, projectHref } from "@/features/portfolio/api";
import { getProfile } from "@/features/profile/api";
import { STACK } from "@/features/profile/cv";
import { postHref } from "@/features/blog/category-color";
import { ApiError } from "@/lib/api/client";
import { trimTrailing } from "@/lib/format";
import type { CurrentUser } from "@/lib/api/types";
import { THEMES, isThemeId, type ThemeId } from "@/lib/themes";

export type LineKind = "cmd" | "out" | "muted" | "err" | "ok";

export interface Line {
  kind: LineKind;
  text: string;
  href?: string;
}

/** Something a listing printed, so `open <n>` can follow it. */
export interface Openable {
  label: string;
  href: string;
}

export interface CommandContext {
  pathname: string;
  user: CurrentUser | null;
  theme: string | undefined;
  startedAt: number;
  history: string[];
  navigate: (href: string) => void;
  setTheme: (theme: ThemeId) => void;
  clear: () => void;
  close: () => void;
  remember: (items: Openable[]) => void;
  recall: () => Openable[];
}

export interface Command {
  name: string;
  summary: string;
  usage?: string;
  hidden?: boolean;
  run: (args: string[], ctx: CommandContext) => Line[] | Promise<Line[]>;
}

const out = (text: string, href?: string): Line => ({ kind: "out", text, href });
const muted = (text: string): Line => ({ kind: "muted", text });
const err = (text: string): Line => ({ kind: "err", text });
const ok = (text: string): Line => ({ kind: "ok", text });

/** The site as a tiny filesystem: directories are pages. */
export const DIRECTORIES: Record<string, string> = {
  "~": "/",
  blog: "/blog",
  work: "/#work",
  about: "/#about",
  contact: "/#contact",
  account: "/account",
  messages: "/messages",
  admin: "/admin",
};

const FILES = ["about.txt", "contact.txt", "stack.txt"];

export function cwdFor(pathname: string): string {
  if (pathname === "/") return "~";
  const first = pathname.split("/").filter(Boolean)[0] ?? "";
  const dir = Object.entries(DIRECTORIES).find(([, href]) => href === `/${first}`)?.[0] ?? first;
  // Sections of the one-page home all live under ~.
  return `~/${dir}`;
}

function resolveDir(arg: string | undefined, pathname: string): string | null {
  if (!arg || arg === "~" || arg === "/" || arg === "~/") return "/";
  if (arg === ".") return pathname;
  if (arg === "..") {
    const parts = pathname.split("/").filter(Boolean);
    parts.pop();
    return `/${parts.join("/")}`;
  }
  const name = trimTrailing(arg.startsWith("~/") ? arg.slice(2) : arg, "/");
  return DIRECTORIES[name] ?? null;
}

/**
 * `select <columns> from <table> [limit n]` (the words after `select`), lower-cased, one
 * optional trailing `;`. Split on whitespace and read word by word, so no regex can backtrack.
 */
function parseSelect(args: string[]): { table: string; limitRaw?: string } | null {
  const words = trimTrailing(args.join(" ").toLowerCase().trim(), ";").split(/\s+/).filter(Boolean);
  const from = words.indexOf("from");
  if (from < 1) return null;
  const rest = words.slice(from + 1);
  const table = rest[0];
  if (!table || !/^\w+$/.test(table)) return null;
  if (rest.length === 1) return { table };
  if (rest.length === 3 && rest[1] === "limit" && /^\d+$/.test(rest[2])) return { table, limitRaw: rest[2] };
  return null;
}

function offline(e: unknown): Line {
  if (e instanceof ApiError && e.unreachable) return err("api: connection refused (the backend is not running yet)");
  return err(`error: ${e instanceof Error ? e.message : "request failed"}`);
}

async function listPosts(q?: string) {
  const page = await blogApi.posts({ limit: 20, q });
  return page.items;
}

function numbered(items: Openable[], ctx: CommandContext): Line[] {
  ctx.remember(items);
  return [
    ...items.map((item, i) => out(`${String(i + 1).padStart(3)}  ${item.label}`, item.href)),
    muted(`${items.length} item${items.length === 1 ? "" : "s"} · open <n> to view`),
  ];
}

function formatUptime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}:${String(m % 60).padStart(2, "0")}`;
  if (m > 0) return `${m} min`;
  return `${s} sec`;
}

const COMMANDS: Command[] = [
  {
    name: "help",
    summary: "list commands",
    run: () => [
      muted("Available commands (read-only). Tab completes, ↑/↓ walks history, Esc closes."),
      ...COMMANDS.filter((c) => !c.hidden).map((c) => out(`  ${c.name.padEnd(9)} ${c.summary}`)),
      muted("Try: ls · cd blog · ls blog · grep rust · select * from projects limit 5 · theme paper"),
    ],
  },
  {
    name: "man",
    summary: "show usage of a command",
    usage: "man <command>",
    run: ([name]) => {
      const cmd = COMMANDS.find((c) => c.name === name);
      if (!cmd) return [err(`No manual entry for ${name ?? "(nothing)"}`)];
      return [out(`${cmd.name} — ${cmd.summary}`), muted(`usage: ${cmd.usage ?? cmd.name}`)];
    },
  },
  {
    name: "ls",
    summary: "list pages, posts (ls blog) or projects (ls work)",
    usage: "ls [blog|work]",
    run: async (args, ctx) => {
      const target = args.find((a) => !a.startsWith("-"));
      const here = target ?? cwdFor(ctx.pathname).replace(/^~\/?/, "");
      if (here === "" || here === "~") {
        return [out([...Object.keys(DIRECTORIES).filter((d) => d !== "~" && d !== "admin").map((d) => `${d}/`), ...FILES].join("   "))];
      }
      if (here === "blog") {
        try {
          const posts = await listPosts();
          if (posts.length === 0) return [muted("total 0 — no posts yet")];
          return numbered(posts.map((p) => ({ label: p.title, href: postHref(p) })), ctx);
        } catch (e) {
          return [offline(e)];
        }
      }
      if (here === "work") {
        try {
          const projects = await listProjects();
          return numbered(projects.map((p) => ({ label: `${p.title}${p.category ? `  (${p.category})` : ""}`, href: projectHref(p) })), ctx);
        } catch (e) {
          return [offline(e)];
        }
      }
      return [err(`ls: cannot access '${here}': No such file or directory`)];
    },
  },
  {
    name: "cd",
    summary: "go to a page (cd blog, cd .., cd ~)",
    usage: "cd [blog|work|about|contact|~|..]",
    run: ([arg], ctx) => {
      const href = resolveDir(arg, ctx.pathname);
      if (href === null) return [err(`cd: ${arg}: No such file or directory`)];
      if (href === "/admin" && ctx.user?.role !== "admin") return [err("cd: admin: Permission denied")];
      ctx.navigate(href);
      return [];
    },
  },
  {
    name: "pwd",
    summary: "print the current page",
    run: (_a, ctx) => [out(`/home/${ctx.user?.username ?? "guest"}${cwdFor(ctx.pathname).slice(1)}`)],
  },
  {
    name: "open",
    summary: "open item <n> from the last listing",
    usage: "open <n>",
    run: ([n], ctx) => {
      const items = ctx.recall();
      const item = items[Number(n) - 1];
      if (!item) return [err(items.length ? `open: no item ${n ?? ""} (1-${items.length})` : "open: run ls blog or ls work first")];
      ctx.navigate(item.href);
      return [muted(`→ ${item.label}`)];
    },
  },
  {
    name: "cat",
    summary: "print a file (about.txt, contact.txt, stack.txt)",
    usage: "cat <file>",
    run: async ([file]) => {
      if (file === "stack.txt") {
        return STACK.map((line) => out(line));
      }
      if (file === "about.txt" || file === "contact.txt") {
        try {
          const data = await getProfile();
          if (!data) return [err(`cat: ${file}: empty`)];
          if (file === "about.txt") return [out(`${data.name} — ${data.role}`), out(""), out(data.bio_short)];
          return [out(`email     ${data.email}`, `mailto:${data.email}`), out(`github    ${data.github_link}`, data.github_link), out(`linkedin  ${data.linkedin_link}`, data.linkedin_link)];
        } catch (e) {
          return [offline(e)];
        }
      }
      return [err(`cat: ${file ?? ""}: No such file or directory`)];
    },
  },
  {
    name: "grep",
    summary: "search posts and projects",
    usage: "grep <words>",
    run: async (args, ctx) => {
      const q = args.join(" ").trim();
      if (!q) return [err("usage: grep <words>")];
      const needle = q.toLowerCase();
      const hits: Openable[] = [];
      let apiDown: Line | null = null;
      try {
        const projects = await listProjects();
        hits.push(...projects.filter((p) => `${p.title} ${p.category ?? ""}`.toLowerCase().includes(needle)).map((p) => ({ label: `work/  ${p.title}`, href: projectHref(p) })));
      } catch (e) {
        apiDown = offline(e);
      }
      try {
        const posts = await listPosts(q);
        hits.push(...posts.map((p) => ({ label: `blog/  ${p.title}`, href: postHref(p) })));
      } catch (e) {
        apiDown = apiDown ?? muted("blog: not searchable yet (backend offline)");
        void e;
      }
      const lines = hits.length ? numbered(hits, ctx) : [muted(`no match for "${q}"`)];
      return apiDown ? [...lines, apiDown] : lines;
    },
  },
  {
    name: "select",
    summary: "SQL, read-only: select * from posts|projects [limit n]",
    usage: "select * from <posts|projects> [limit n]",
    run: async (args, ctx) => {
      const query = parseSelect(args);
      if (!query) return [err("ERROR 1064 (42000): You have an error in your SQL syntax")];
      const { table, limitRaw } = query;
      const limit = Math.min(Number(limitRaw ?? 10), 50);
      const started = performance.now();
      try {
        let items: Openable[];
        if (table === "projects") items = (await listProjects()).map((p) => ({ label: p.title, href: projectHref(p) }));
        else if (table === "posts") items = (await listPosts()).map((p) => ({ label: p.title, href: postHref(p) }));
        else return [err(`ERROR 1142 (42000): SELECT command denied to user 'guest' for table '${table}'`)];
        const rows = items.slice(0, limit);
        const width = Math.max(5, ...rows.map((r) => r.label.length));
        const bar = `+-----+-${"-".repeat(width)}-+`;
        ctx.remember(rows);
        return [
          muted(bar),
          out(`| #   | ${"title".padEnd(width)} |`),
          muted(bar),
          ...rows.map((r, i) => out(`| ${String(i + 1).padEnd(3)} | ${r.label.padEnd(width)} |`, r.href)),
          muted(bar),
          muted(`${rows.length} rows in set (${((performance.now() - started) / 1000).toFixed(2)} sec)`),
        ];
      } catch (e) {
        return [offline(e)];
      }
    },
  },
  {
    name: "mysql",
    summary: "connect to the database (sort of)",
    run: () => [
      out("Welcome to the MariaDB monitor.  Commands end with ; or \\g."),
      out("Server version: 12.3.4-MariaDB-galera  wsrep_cluster_size=3"),
      muted("You are 'guest'@'browser'. Only SELECT on posts and projects is granted."),
    ],
  },
  {
    name: "theme",
    summary: "list or switch colour theme",
    usage: `theme [${THEMES.map((t) => t.id).join("|")}]`,
    run: ([name], ctx) => {
      if (!name) return THEMES.map((t) => out(`${t.id === ctx.theme ? "*" : " "} ${t.id}`));
      if (!isThemeId(name)) return [err(`theme: unknown theme '${name}'`)];
      ctx.setTheme(name);
      return [ok(`theme → ${name}`)];
    },
  },
  {
    name: "whoami",
    summary: "who you are signed in as",
    run: (_a, ctx) => [out(ctx.user ? ctx.user.username : "guest")],
  },
  {
    name: "id",
    summary: "user and groups",
    hidden: true,
    run: (_a, ctx) =>
      ctx.user
        ? [out(`uid=${ctx.user.username} groups=${ctx.user.role === "admin" ? "admin,readers" : "readers"}`)]
        : [out("uid=guest groups=visitors")],
  },
  {
    name: "login",
    summary: "go to the login page",
    run: (_a, ctx) => {
      if (ctx.user) return [muted(`already signed in as ${ctx.user.username}`)];
      ctx.navigate("/login");
      return [];
    },
  },
  {
    name: "history",
    summary: "commands you ran",
    run: (_a, ctx) => ctx.history.map((h, i) => out(`${String(i + 1).padStart(4)}  ${h}`)),
  },
  {
    name: "clear",
    summary: "clear the screen (Ctrl+L)",
    run: (_a, ctx) => {
      ctx.clear();
      return [];
    },
  },
  {
    name: "date",
    summary: "current time in Bangkok",
    run: () => [out(new Date().toLocaleString("en-GB", { timeZone: "Asia/Bangkok", dateStyle: "full", timeStyle: "long" }))],
  },
  {
    name: "uptime",
    summary: "how long you have been here",
    run: (_a, ctx) => [out(`up ${formatUptime(Date.now() - ctx.startedAt)}, 1 user, load average: 0.00, 0.01, 0.05`)],
  },
  {
    name: "uname",
    summary: "system information",
    hidden: true,
    run: () => [out("wannasingh.dev 15.1 Next.js React-19 x86_64 GNU/Linux")],
  },
  {
    name: "neofetch",
    summary: "about this site, in style",
    run: (_a, ctx) => [
      out("   _______      guest@wannasingh.dev"),
      out("  |  ___  |     --------------------"),
      out("  | |   | |     OS: wannasingh.dev"),
      out(`  | |___| |     Theme: ${ctx.theme ?? "ink"}`),
      out("  |_______|     Frontend: Next.js 15 · React 19"),
      out("   _|___|_      Backend: Rust (axum) — in progress"),
      out("                DB: MariaDB 12.3 Galera × 3"),
      out(`                Uptime: ${formatUptime(Date.now() - ctx.startedAt)}`),
    ],
  },
  {
    name: "echo",
    summary: "print text",
    hidden: true,
    run: (args) => [out(args.join(" "))],
  },
  {
    name: "sudo",
    summary: "try it",
    hidden: true,
    run: (_a, ctx) => [err(`${ctx.user?.username ?? "guest"} is not in the sudoers file. This incident will be reported.`)],
  },
  {
    name: "rm",
    summary: "remove files",
    hidden: true,
    run: (args) =>
      args.includes("-rf") ? [err("rm: refusing to remove '/': this is a portfolio, not a staging server")] : [err("rm: read-only file system")],
  },
  {
    name: "exit",
    summary: "close the terminal",
    run: (_a, ctx) => {
      ctx.close();
      return [];
    },
  },
];

export const COMMAND_NAMES = COMMANDS.map((c) => c.name);

export function findCommand(name: string): Command | undefined {
  return COMMANDS.find((c) => c.name === name.toLowerCase());
}

/** Splits on whitespace, keeping "quoted words" together. */
export function tokenize(input: string): string[] {
  return (input.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((t) => t.replace(/^["']|["']$/g, ""));
}

/** Completion for the word under the cursor: command names first, then cd/ls/cat targets. */
export function complete(input: string): string[] {
  const tokens = input.split(/\s+/);
  if (tokens.length <= 1) return COMMAND_NAMES.filter((n) => n.startsWith(tokens[0] ?? ""));
  const [cmd, ...rest] = tokens;
  const word = rest[rest.length - 1] ?? "";
  const pool =
    cmd === "cd" || cmd === "ls"
      ? Object.keys(DIRECTORIES).filter((d) => d !== "~")
      : cmd === "cat"
        ? FILES
        : cmd === "theme"
          ? THEMES.map((t) => t.id)
          : cmd === "man"
            ? COMMAND_NAMES
            : [];
  return pool.filter((p) => p.startsWith(word));
}
