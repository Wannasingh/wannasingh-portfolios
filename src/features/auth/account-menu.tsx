"use client";

import Link from "next/link";
import { useState } from "react";
import {
  Bell,
  Flag,
  KeyRound,
  Repeat2,
  LayoutDashboard,
  LogOut,
  MessageCircle,
  UserRound,
} from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useAuth } from "@/features/auth/auth-context";
import { useUnread } from "@/features/notifications/unread-context";
import { UserAvatar } from "@/components/ui/user-avatar";
import { CountBadge, IconLink } from "@/components/layout/icon-button";
import { Skeleton } from "@/components/ui/skeleton";

const itemClass =
  "flex w-full items-center gap-2 rounded-sm px-3 py-1.5 text-left text-[13px] text-muted-foreground hover:bg-muted hover:text-foreground";

export function AccountMenu({
  onNavigate,
}: Readonly<{ onNavigate?: () => void }>) {
  const { status, user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const { messages: unreadMessages, notifications: unreadNotifications } =
    useUnread();

  if (status === "loading")
    return (
      <Skeleton
        aria-label="Loading account"
        role="status"
        className="h-7 w-7 rounded-full"
      />
    );

  if (!user) {
    return (
      <IconLink href="/login" label="Log in">
        <UserRound />
      </IconLink>
    );
  }

  const close = () => {
    setOpen(false);
    onNavigate?.();
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          className="relative flex items-center gap-2"
          aria-label="Account menu"
        >
          <UserAvatar
            src={user.profile_pic}
            name={user.name}
            className="h-7 w-7"
          />
          <CountBadge count={unreadMessages + unreadNotifications} />
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-56 p-1">
        <div className="border-b border-border px-3 py-2">
          <p className="truncate text-[13px] text-foreground">{user.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            @{user.username}
          </p>
        </div>
        <Link href="/account" onClick={close} className={itemClass}>
          <UserRound className="h-3.5 w-3.5" /> Profile
        </Link>
        <Link
          href={`/u/${encodeURIComponent(user.username)}`}
          onClick={close}
          className={itemClass}
        >
          <Repeat2 className="h-3.5 w-3.5" /> Reposts
        </Link>
        <Link href="/messages" onClick={close} className={itemClass}>
          <MessageCircle className="h-3.5 w-3.5" /> Messages
          {unreadMessages > 0 && (
            <span className="ml-auto text-primary">{unreadMessages}</span>
          )}
        </Link>
        <Link href="/notifications" onClick={close} className={itemClass}>
          <Bell className="h-3.5 w-3.5" /> Notifications
          {unreadNotifications > 0 && (
            <span className="ml-auto text-primary">{unreadNotifications}</span>
          )}
        </Link>
        <Link href="/account#password" onClick={close} className={itemClass}>
          <KeyRound className="h-3.5 w-3.5" /> Password
        </Link>
        {user.role === "admin" && (
          <Link href="/admin/blog" onClick={close} className={itemClass}>
            <LayoutDashboard className="h-3.5 w-3.5" /> Admin
          </Link>
        )}
        {user.role === "admin" && (
          <Link
            href="/admin/blog/reports"
            onClick={close}
            className={itemClass}
          >
            <Flag className="h-3.5 w-3.5" /> Reports
          </Link>
        )}
        <button
          className={`${itemClass} border-t border-border`}
          onClick={() => {
            close();
            void logout("/");
          }}
        >
          <LogOut className="h-3.5 w-3.5" /> Log out
        </button>
      </PopoverContent>
    </Popover>
  );
}
