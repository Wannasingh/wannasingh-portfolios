"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { PageColumn, PageHeader } from "@/components/layout/page";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldActions,
  FormMessage,
  LineInput,
} from "@/components/ui/field";
import { TextLink } from "@/components/ui/text-link";
import { useAuth } from "@/features/auth/auth-context";
import { GoogleButton } from "@/features/auth/google-button";
import { GuestOnly } from "@/features/auth/route-guards";
import {
  NO_ERRORS,
  oauthErrorMessage,
  toFormErrors,
  type FormErrors,
} from "@/features/auth/form-errors";
import { useNextPath } from "@/features/auth/use-next-path";
import { AuthFormSkeleton } from "@/features/auth/auth-form-skeleton";

export function LoginPage() {
  const next = useNextPath();
  const oauthError = oauthErrorMessage(useSearchParams().get("error"));
  const { login } = useAuth();
  const router = useRouter();
  const [form, setForm] = useState({ email: "", password: "" });
  const [errors, setErrors] = useState<FormErrors>(NO_ERRORS);
  const [busy, setBusy] = useState(false);

  const onChange = (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setErrors(NO_ERRORS);
    try {
      await login(form);
      router.replace(next);
    } catch (err) {
      setErrors(toFormErrors(err));
      setBusy(false);
    }
  };

  const signupHref =
    next === "/account"
      ? "/signup"
      : `/signup?next=${encodeURIComponent(next)}`;

  return (
    <GuestOnly next={next} fallback={<AuthFormSkeleton fields={2} />}>
      <PageColumn className="max-w-md">
        <PageHeader
          label="~/login"
          title="Welcome back."
          subtitle="Sign in to comment, like posts and send messages."
        />

        <div className="space-y-8">
          <FormMessage>{oauthError}</FormMessage>
          <GoogleButton next={next} divider />

          <form method="post" onSubmit={onSubmit} className="space-y-5" noValidate>
            <Field label="Email" htmlFor="email" error={errors.fields.email}>
              <LineInput
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                value={form.email}
                onChange={onChange}
                required
                autoFocus
                aria-invalid={Boolean(errors.fields.email)}
                placeholder="you@example.com"
              />
            </Field>
            <Field
              label="Password"
              htmlFor="password"
              error={errors.fields.password}
            >
              <LineInput
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                value={form.password}
                onChange={onChange}
                required
                aria-invalid={Boolean(errors.fields.password)}
              />
            </Field>
            <FieldActions>
              <FormMessage>{errors.message}</FormMessage>
              <Button
                type="submit"
                size="sm"
                disabled={busy}
                className="ml-auto"
              >
                {busy ? "Signing in…" : "Sign in"} <ArrowRight />
              </Button>
            </FieldActions>
          </form>

          <p className="text-muted-foreground">
            New here? <TextLink className="hit-area" href={signupHref}>Create an account</TextLink>
          </p>
        </div>
      </PageColumn>
    </GuestOnly>
  );
}
