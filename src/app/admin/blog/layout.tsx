import type { Metadata } from "next";
import { RequireRole } from "@/features/auth/route-guards";

export const metadata: Metadata = {
  title: "Blog editor",
  robots: { index: false, follow: false },
};

export default function BlogEditorLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return <RequireRole role="admin">{children}</RequireRole>;
}
