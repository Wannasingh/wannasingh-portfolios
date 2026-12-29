"use client";

import { useEffect, useRef, useState } from "react";
import { LineTextarea, FormMessage } from "@/components/ui/field";
import { Kbd } from "@/components/ui/kbd";
import { toFormErrors } from "@/features/auth/form-errors";
import { cn } from "@/lib/utils";

const MAX = 1000;

/** One composer for a new comment, a reply and an edit. ⌘/Ctrl+Enter submits, Esc cancels. */
export function CommentComposer({
  initial = "",
  placeholder = "Write a comment…",
  submitLabel = "Post",
  autoFocus = false,
  onSubmit,
  onCancel,
}: Readonly<{
  initial?: string;
  placeholder?: string;
  submitLabel?: string;
  autoFocus?: boolean;
  /** Resolves when saved; throws an ApiError to show its message. */
  onSubmit: (text: string) => Promise<void>;
  onCancel?: () => void;
}>) {
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!autoFocus || !ref.current) return;
    ref.current.focus();
    ref.current.setSelectionRange(
      ref.current.value.length,
      ref.current.value.length,
    );
  }, [autoFocus]);

  const length = text.trim().length;
  const tooLong = text.length > MAX;
  const disabled = busy || length === 0 || tooLong || text === initial;

  async function submit() {
    if (disabled) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(text.trim());
      setText("");
    } catch (err) {
      const errors = toFormErrors(err);
      setError(errors.fields.text ?? errors.fields.parent_id ?? errors.message);
    } finally {
      setBusy(false);
    }
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void submit();
    } else if (event.key === "Escape" && onCancel) {
      event.preventDefault();
      onCancel();
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <LineTextarea
        ref={ref}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        rows={Math.min(8, Math.max(2, text.split("\n").length))}
        aria-label={placeholder}
        aria-invalid={Boolean(error) || tooLong}
        maxLength={MAX + 200}
      />
      <div className="mt-2 flex items-center justify-between gap-3">
        <span
          className={cn(
            "font-mono text-[11px] text-muted-foreground",
            tooLong && "text-destructive",
          )}
        >
          {text.length > MAX * 0.8 ? (
            `${text.length}/${MAX}`
          ) : (
            <span className="hidden sm:inline">
              <Kbd>⌘</Kbd> <Kbd>↵</Kbd> to {submitLabel.toLowerCase()}
            </span>
          )}
        </span>
        <div className="flex items-center gap-4 font-mono text-[12px]">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="text-muted-foreground hover:text-foreground"
            >
              cancel
            </button>
          )}
          <button
            type="submit"
            disabled={disabled}
            className="hit-area text-foreground underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline"
          >
            {busy ? "saving…" : submitLabel.toLowerCase()}
          </button>
        </div>
      </div>
      <FormMessage className="mt-1">{error}</FormMessage>
    </form>
  );
}
