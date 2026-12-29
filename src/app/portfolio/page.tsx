import type { Metadata } from "next";
import WorkPage from "@/features/portfolio/work-page";

export const metadata: Metadata = { title: "Work" };

export default function Page() {
  return <WorkPage />;
}
