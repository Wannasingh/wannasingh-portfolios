"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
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
  toFormErrors,
  type FormErrors,
} from "@/features/auth/form-errors";
import { useNextPath } from "@/features/auth/use-next-path";
import { AuthFormSkeleton } from "@/features/auth/auth-form-skeleton";

const EMPTY = { name: "", username: "", email: "", password: "" };
type SignupForm = typeof EMPTY;

const FIELDS: ReadonlyArray<{
  name: keyof SignupForm;
  label: string;
  type: string;
  autoComplete: string;
  placeholder?: string;
  hint?: string;
}> = [
  {
    name: "name",
    label: "Name",
    type: "text",
    autoComplete: "name",
    placeholder: "Your name",
  },
  {
    name: "username",
    label: "Username",
    type: "text",
    autoComplete: "username",
    placeholder: "db_admin",
    hint: "3–30 letters, digits or _",
  },
  {
    name: "email",
    label: "Email",
    type: "email",
    autoComplete: "email",
    placeholder: "you@example.com",
  },
  {
    name: "password",
    label: "Password",
    type: "password",
    autoComplete: "new-password",
    hint: "At least 8 characters",
  },
];

export function SignupPage() {
  const next = useNextPath();
  const { register } = useAuth();
  const router = useRouter();
  const [form, setForm] = useState<SignupForm>(EMPTY);
  const [errors, setErrors] = useState<FormErrors>(NO_ERRORS);
  const [busy, setBusy] = useState(false);

  const onChange = (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setErrors(NO_ERRORS);
    try {
      // The backend signs the new account in and sets the session cookie.
      await register(form);
      router.replace(next);
    } catch (err) {
      setErrors(toFormErrors(err));
      setBusy(false);
    }
  };

  const loginHref =
    next === "/account" ? "/login" : `/login?next=${encodeURIComponent(next)}`;

  return (
    <GuestOnly next={next} fallback={<AuthFormSkeleton fields={4} />}>
      <PageColumn className="max-w-md">
        <PageHeader
          label="~/signup"
          title="Create an account."
          subtitle="One account for the blog, comments and messages."
        />

        <div className="space-y-8">
          <GoogleButton next={next} label="Sign up with Google" divider />

          <form method="post" onSubmit={onSubmit} className="space-y-5" noValidate>
            {FIELDS.map((field, i) => (
              <Field
                key={field.name}
                label={field.label}
                htmlFor={field.name}
                error={errors.fields[field.name]}
              >
                <LineInput
                  id={field.name}
                  name={field.name}
                  type={field.type}
                  autoComplete={field.autoComplete}
                  value={form[field.name]}
                  onChange={onChange}
                  required
                  autoFocus={i === 0}
                  placeholder={field.placeholder}
                  aria-invalid={Boolean(errors.fields[field.name])}
                  aria-describedby={
                    field.hint ? `${field.name}-hint` : undefined
                  }
                />
                {field.hint && !errors.fields[field.name] && (
                  <p
                    id={`${field.name}-hint`}
                    className="mt-1 text-[12px] text-muted-foreground"
                  >
                    {field.hint}
                  </p>
                )}
              </Field>
            ))}
            <FieldActions>
              <FormMessage>{errors.message}</FormMessage>
              <Button
                type="submit"
                size="sm"
                disabled={busy}
                className="ml-auto"
              >
                {busy ? "Creating…" : "Create account"} <ArrowRight />
              </Button>
            </FieldActions>
          </form>

          <p className="text-muted-foreground">
            Already have an account?{" "}
            <TextLink className="hit-area" href={loginHref}>Sign in</TextLink>
          </p>
        </div>
      </PageColumn>
    </GuestOnly>
  );
}
