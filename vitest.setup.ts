import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// Globals are off, so Testing Library cannot register its own cleanup.
afterEach(() => cleanup());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() }),
  usePathname: () => "/",
}));

vi.mock("next/image", async () => {
  const React = await import("react");
  return {
    default: (props: React.ImgHTMLAttributes<HTMLImageElement>) =>
      React.createElement("img", { ...props, alt: props.alt ?? "" }),
  };
});

// No animation delays in tests: motion.* renders the plain element without motion props.
vi.mock("framer-motion", async () => {
  const React = await import("react");
  const motionProps = ["animate", "initial", "whileHover", "whileTap", "whileInView", "viewport", "transition", "exit", "variants"];
  const plain = (tag: string) => {
    const Plain = React.forwardRef<HTMLElement, Record<string, unknown> & { children?: React.ReactNode }>(
      ({ children, ...props }, ref) => {
        const clean = Object.fromEntries(Object.entries(props).filter(([k]) => !motionProps.includes(k)));
        return React.createElement(tag, { ...clean, ref }, children as React.ReactNode);
      },
    );
    Plain.displayName = `motion.${tag}`;
    return Plain;
  };
  return {
    motion: Object.fromEntries(["div", "section", "h1", "p", "span", "button", "article"].map((t) => [t, plain(t)])),
    AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
  };
});

vi.mock("nodemailer", () => {
  const createTransport = vi.fn(() => ({ sendMail: vi.fn().mockResolvedValue({ messageId: "mock-id" }) }));
  return { default: { createTransport }, createTransport };
});

// Icon packs: every named export is a tiny <svg> with a test id.
async function iconPack(prefix: string) {
  const React = await import("react");
  return new Proxy(
    {},
    {
      // Vitest checks `name in module` before reading an export, so answer that too.
      has: (_target, prop) => prop !== "then",
      get: (_target, prop) =>
        prop === "then"
          ? undefined
          : (props: Record<string, unknown>) =>
              React.createElement("svg", { ...props, "data-testid": `${prefix}-${String(prop).toLowerCase()}` }),
    },
  );
}
vi.mock("lucide-react", () => iconPack("lucide"));
vi.mock("react-icons/fa", () => iconPack("fa"));
vi.mock("react-icons/fa6", () => iconPack("fa6"));
vi.mock("react-icons/si", () => iconPack("si"));
vi.mock("react-icons/md", () => iconPack("md"));

vi.mock("sonner", () => ({
  toast: {
    promise: vi.fn(async (promise: Promise<unknown>, options: { success?: unknown; error?: unknown }) => {
      try {
        const res = await promise;
        return typeof options.success === "function" ? await options.success(res) : res;
      } catch (err) {
        if (typeof options.error === "function") options.error(err);
        throw err;
      }
    }),
    success: vi.fn(),
    error: vi.fn(),
  },
}));
