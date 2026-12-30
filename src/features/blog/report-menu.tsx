"use client";

// PF-25: "report" on a post or a comment. Signed-in readers pick a reason (and a note for
// "other"); admins see it in /admin/blog/reports. Reporting twice is fine: it is counted once.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Flag } from "lucide-react";
import { toast } from "sonner";
import { FormMessage, LineTextarea } from "@/components/ui/field";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAuth } from "@/features/auth/auth-context";
import { toFormErrors } from "@/features/auth/form-errors";
import type { Reported, ReportReason, ReportRequest } from "@/lib/api/types";
import { cn } from "@/lib/utils";

export const REPORT_REASONS: { value: ReportReason; label: string }[] = [
  { value: "spam", label: "Spam or advertising" },
  { value: "harassment", label: "Harassment or bullying" },
  { value: "hate", label: "Hate speech" },
  { value: "violence", label: "Violence or threats" },
  { value: "sexual", label: "Sexual content" },
  { value: "misinformation", label: "False information" },
  { value: "copyright", label: "Copyright" },
  { value: "other", label: "Something else" },
];

export function reasonLabel(reason: ReportReason): string {
  return REPORT_REASONS.find((r) => r.value === reason)?.label ?? reason;
}

export function ReportMenu({
  label,
  onReport,
  className,
  icon = false,
}: Readonly<{
  label: string;
  onReport: (body: ReportRequest) => Promise<Reported>;
  className?: string;
  /** Show a flag icon instead of the word. */
  icon?: boolean;
}>) {
  const { status } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function onOpenChange(next: boolean) {
    if (next && status !== "authenticated") {
      router.push(`/login?next=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    setOpen(next);
    if (!next) {
      setReason(null);
      setNote("");
      setError(null);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!reason) return;
    setBusy(true);
    setError(null);
    try {
      const result = await onReport({ reason, note: note.trim() || null });
      toast.success(result.created ? "Reported. Thank you." : "You already reported this.");
      onOpenChange(false);
    } catch (err) {
      const errors = toFormErrors(err);
      setError(errors.fields.note ?? errors.fields.reason ?? errors.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={label} className={cn("inline-flex items-center gap-1.5", className)}>
          {icon ? <Flag className="h-4 w-4" aria-hidden /> : "report"}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-4">
        <form method="post" onSubmit={submit}>
          <fieldset>
            <legend className="mb-3 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              Why are you reporting this?
            </legend>
            <div className="space-y-1">
              {REPORT_REASONS.map((r) => (
                <label key={r.value} className="flex cursor-pointer items-center gap-2 py-1 text-[13px]">
                  <input
                    type="radio"
                    name="reason"
                    value={r.value}
                    checked={reason === r.value}
                    onChange={() => setReason(r.value)}
                    className="h-3.5 w-3.5 accent-foreground"
                  />
                  {r.label}
                </label>
              ))}
            </div>
          </fieldset>
          <LineTextarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={reason === "other" ? "Tell us what's wrong (required)" : "Anything to add? (optional)"}
            aria-label="Note"
            rows={2}
            maxLength={500}
            className="mt-3 text-[13px]"
          />
          <FormMessage className="mt-1">{error}</FormMessage>
          <div className="mt-3 flex justify-end gap-4 font-mono text-[12px]">
            <button type="button" onClick={() => onOpenChange(false)} className="hit-area text-muted-foreground hover:text-foreground">
              cancel
            </button>
            <button
              type="submit"
              disabled={!reason || busy || (reason === "other" && !note.trim())}
              className="hit-area text-foreground underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline"
            >
              {busy ? "sending…" : "report"}
            </button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
