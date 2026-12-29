import type { Metadata } from "next";
import AboutPage from "@/features/profile/about-page";

export const metadata: Metadata = { title: "About" };

export default function Page() {
  return <AboutPage />;
}
