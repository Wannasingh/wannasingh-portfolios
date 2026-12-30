"use client";

import { useEffect, useState } from "react";
import { authApi } from "@/lib/api/endpoints";
import { cn } from "@/lib/utils";
import { LabeledDivider } from "@/components/ui/labeled-divider";

/** Whether this environment offers Google sign-in (asked once per page). */
export function useGoogleEnabled(): boolean | null {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    authApi
      .options()
      .then((options) => active && setEnabled(options.google))
      .catch(() => active && setEnabled(false));
    return () => {
      active = false;
    };
  }, []);
  return enabled;
}

function GoogleMark() {
  // The four-colour "G", drawn small so it reads on every theme.
  return (
    <svg viewBox="0 0 48 48" aria-hidden className="h-4 w-4 shrink-0">
      <path
        fill="#EA4335"
        d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 7l7.4 5.7c4.3-4 6.9-9.9 6.9-17.2z"
      />
      <path
        fill="#FBBC05"
        d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.7l7.9-6.1z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"
      />
    </svg>
  );
}

/**
 * A plain link, not a fetch: the backend sends the browser to Google and back.
 * Hidden while unknown, and when this environment has no Google client.
 * `divider` adds an "or" rule under it, so forms read "Google — or — email".
 */
export function GoogleButton({
  next,
  label = "Continue with Google",
  divider = false,
  className,
}: Readonly<{
  next: string;
  label?: string;
  divider?: boolean;
  className?: string;
}>) {
  const enabled = useGoogleEnabled();
  if (!enabled) return null;
  const button = (
    <a
      href={authApi.googleStartUrl(next)}
      className={cn(
        "flex h-10 w-full items-center justify-center gap-3 rounded-sm border border-border text-[13px] text-foreground transition-colors hover:border-foreground hover:bg-muted",
        className,
      )}
    >
      <GoogleMark />
      {label}
    </a>
  );
  if (!divider) return button;
  return (
    <div className="space-y-6">
      {button}
      <LabeledDivider label="or" />
    </div>
  );
}
