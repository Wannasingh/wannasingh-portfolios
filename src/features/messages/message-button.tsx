"use client";

// PF-14: "Message" on a profile: opens (or finds) the conversation and goes to it. Signed-out
// readers go to sign-in first; nobody sees it on their own profile.

import { useRouter } from "next/navigation";
import { useState } from "react";
import { MessageCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useAuth } from "@/features/auth/auth-context";
import { errorMessage } from "@/lib/api/client";
import { messageApi } from "@/lib/api/endpoints";

export function MessageButton({ username }: Readonly<{ username: string }>) {
  const { status, user } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  if (status === "loading" || user?.username === username) return null;

  const open = async () => {
    if (!user) {
      router.push(`/login?next=${encodeURIComponent(`/u/${username}`)}`);
      return;
    }
    setBusy(true);
    try {
      const { id } = await messageApi.start(username);
      router.push(`/messages/${id}`);
    } catch (err) {
      toast.error(errorMessage(err, "Could not open the conversation"));
      setBusy(false);
    }
  };

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={open}
      disabled={busy}
      className="gap-1.5"
    >
      {busy ? (
        <Spinner className="h-3.5 w-3.5" />
      ) : (
        <MessageCircle className="h-3.5 w-3.5" aria-hidden />
      )}
      Message
    </Button>
  );
}
