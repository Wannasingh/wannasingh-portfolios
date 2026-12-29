import { forwardRef } from "react";
import { Overline } from "@/components/ui/overline";
import { cn } from "@/lib/utils";

/** Label beside an underlined control on wide screens, above it on narrow ones. */
export function Field({
  label,
  htmlFor,
  error,
  children,
}: Readonly<{
  label: string;
  htmlFor: string;
  error?: string;
  children: React.ReactNode;
}>) {
  return (
    <div className="grid gap-1 sm:grid-cols-[6.5rem_1fr] sm:items-start sm:gap-4">
      <Overline asChild className="sm:pt-2.5">
        <label htmlFor={htmlFor}>{label}</label>
      </Overline>
      <div>
        {children}
        {error && <p className="mt-1 text-[12px] text-destructive">{error}</p>}
      </div>
    </div>
  );
}

/** Empty first column, so actions line up with the fields above. */
export function FieldActions({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="grid gap-4 pt-2 sm:grid-cols-[6.5rem_1fr]">
      <span aria-hidden />
      <div className="flex flex-wrap items-center justify-between gap-4">
        {children}
      </div>
    </div>
  );
}

const lineControl =
  "w-full border-0 border-b border-border bg-transparent px-0 py-2 text-[13px] text-foreground outline-none transition-colors placeholder:text-muted-foreground/60 focus:border-foreground aria-[invalid=true]:border-destructive";

export const LineInput = forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(function LineInput({ className, ...props }, ref) {
  return <input ref={ref} className={cn(lineControl, className)} {...props} />;
});

export const LineTextarea = forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(function LineTextarea({ className, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      className={cn(lineControl, "resize-y", className)}
      {...props}
    />
  );
});

/** One line of feedback under a form: an error or a confirmation. Announced to screen readers. */
export function FormMessage({
  tone = "error",
  children,
  className,
}: Readonly<{
  tone?: "error" | "success";
  children?: React.ReactNode;
  className?: string;
}>) {
  if (!children) return null;
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "text-[12px]",
        tone === "error" ? "text-destructive" : "text-live",
        className,
      )}
    >
      {children}
    </p>
  );
}
