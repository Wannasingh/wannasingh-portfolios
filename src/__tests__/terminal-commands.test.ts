import { describe, it, expect, vi } from "vitest";
vi.mock("@/app/lib/api-client", () => ({ db: {} }));
vi.mock("@/lib/api/endpoints", () => ({ blogApi: {} }));

import { complete, cwdFor, findCommand, tokenize, type CommandContext } from "@/features/terminal/commands";

function ctx(overrides: Partial<CommandContext> = {}): CommandContext {
  return {
    pathname: "/blog",
    user: null,
    theme: "ink",
    startedAt: Date.now(),
    history: [],
    navigate: vi.fn(),
    setTheme: vi.fn(),
    clear: vi.fn(),
    close: vi.fn(),
    remember: vi.fn(),
    recall: () => [],
    ...overrides,
  };
}

describe("site terminal commands", () => {
  it("tokenizes quoted words together", () => {
    expect(tokenize('grep "replica lag" now')).toEqual(["grep", "replica lag", "now"]);
  });

  it("maps pages to a working directory", () => {
    expect(cwdFor("/")).toBe("~");
    expect(cwdFor("/blog/12")).toBe("~/blog");
  });

  it("completes commands and cd targets", () => {
    expect(complete("ne")).toEqual(["neofetch"]);
    expect(complete("cd bl")).toEqual(["blog"]);
    expect(complete("theme p")).toEqual(["paper"]);
  });

  it("cd navigates and refuses admin for guests", async () => {
    const c = ctx();
    await findCommand("cd")!.run(["work"], c);
    expect(c.navigate).toHaveBeenCalledWith("/#work");
    const denied = await findCommand("cd")!.run(["admin"], c);
    expect(denied[0]?.kind).toBe("err");
  });

  it("theme rejects unknown names and switches known ones", async () => {
    const c = ctx();
    expect((await findCommand("theme")!.run(["neon"], c))[0]?.kind).toBe("err");
    await findCommand("theme")!.run(["blueprint"], c);
    expect(c.setTheme).toHaveBeenCalledWith("blueprint");
  });

  it("select only allows public tables", async () => {
    const lines = await findCommand("select")!.run(["*", "from", "users"], ctx());
    expect(lines[0]?.text).toMatch(/SELECT command denied/);
  });

  it("select rejects malformed SQL without a regex (PF-36)", async () => {
    for (const args of [["*"], ["from", "posts"], ["*", "from", "posts", "limit"], ["*", "from", "posts", "limit", "x"], ["*", "from", "posts", "where", "1"]]) {
      const lines = await findCommand("select")!.run(args, ctx());
      expect(lines[0]?.text).toMatch(/ERROR 1064/);
    }
    const denied = await findCommand("select")!.run(["*", "FROM", "users", "LIMIT", "5;"], ctx());
    expect(denied[0]?.text).toMatch(/SELECT command denied/);
  });
});
