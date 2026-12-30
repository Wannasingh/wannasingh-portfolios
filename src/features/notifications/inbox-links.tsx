"use client";

// PF-14: the messages and notifications icons in the command bar, before the account icon.
// Only for signed-in people; each shows its unread counter.

import { usePathname } from "next/navigation";
import { Bell, MessageCircle } from "lucide-react";
import { IconLink } from "@/components/layout/icon-button";
import { useAuth } from "@/features/auth/auth-context";
import { useUnread } from "@/features/notifications/unread-context";

export function InboxLinks() {
  const { status } = useAuth();
  const { notifications, messages } = useUnread();
  const pathname = usePathname() ?? "/";
  if (status !== "authenticated") return null;
  return (
    <>
      <IconLink
        href="/messages"
        label="Messages"
        badge={messages}
        active={pathname.startsWith("/messages")}
      >
        <MessageCircle />
      </IconLink>
      <IconLink
        href="/notifications"
        label="Notifications"
        badge={notifications}
        active={pathname.startsWith("/notifications")}
      >
        <Bell />
      </IconLink>
    </>
  );
}
