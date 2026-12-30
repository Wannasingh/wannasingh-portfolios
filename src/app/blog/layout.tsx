import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Blog",
  description: "Notes from the data layer: databases, Rust and infrastructure.",
};

export default function BlogLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className="flex flex-1 flex-col">{children}</div>;
}
