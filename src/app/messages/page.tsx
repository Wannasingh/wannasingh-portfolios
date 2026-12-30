import type { Metadata } from "next";
import InboxPage from "@/features/messages/inbox-page";

export const metadata: Metadata = {
  title: "Messages",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <InboxPage />;
}
