"use client";

// /account: the signed-in person's profile, sign-in methods, password and session.

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Check, LogOut } from "lucide-react";
import { PageColumn, PageHeader } from "@/components/layout/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldActions,
  FormMessage,
  LineInput,
  LineTextarea,
} from "@/components/ui/field";
import { SectionRow, SectionTable } from "@/components/ui/section-table";
import { StatusDot } from "@/components/ui/status-dot";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useAuth } from "@/features/auth/auth-context";
import { GoogleButton, useGoogleEnabled } from "@/features/auth/google-button";
import { RequireRole } from "@/features/auth/route-guards";
import {
  NO_ERRORS,
  oauthErrorMessage,
  toFormErrors,
  type FormErrors,
} from "@/features/auth/form-errors";
import { authApi, profileApi } from "@/lib/api/endpoints";
import type { CurrentUser } from "@/lib/api/types";
import { AccountSkeleton } from "@/features/auth/account-skeleton";

/** Submit state shared by the account forms. */
function useFormSubmit() {
  const [errors, setErrors] = useState<FormErrors>(NO_ERRORS);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setSaved(false);
    setErrors(NO_ERRORS);
    try {
      await action();
      setSaved(true);
    } catch (err) {
      setErrors(toFormErrors(err));
    } finally {
      setBusy(false);
    }
  };
  return { errors, saved, busy, run };
}

function ProfileForm({ user }: Readonly<{ user: CurrentUser }>) {
  const { setUser } = useAuth();
  const [form, setForm] = useState({
    name: user.name,
    username: user.username,
    bio: user.bio ?? "",
  });
  const { errors, saved, busy, run } = useFormSubmit();
  const onChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
  ) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  return (
    <form
      method="post"
      className="space-y-5 pt-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          const { user: updated } = await profileApi.update({
            ...form,
            bio: form.bio.trim() || null,
          });
          setUser(updated);
        });
      }}
    >
      <Field label="Name" htmlFor="name" error={errors.fields.name}>
        <LineInput
          id="name"
          name="name"
          value={form.name}
          onChange={onChange}
          autoComplete="name"
          aria-invalid={Boolean(errors.fields.name)}
        />
      </Field>
      <Field label="Username" htmlFor="username" error={errors.fields.username}>
        <LineInput
          id="username"
          name="username"
          value={form.username}
          onChange={onChange}
          autoComplete="username"
          aria-invalid={Boolean(errors.fields.username)}
        />
      </Field>
      <Field label="Bio" htmlFor="bio" error={errors.fields.bio}>
        <LineTextarea
          id="bio"
          name="bio"
          rows={3}
          value={form.bio}
          onChange={onChange}
          placeholder="A line about you"
          aria-invalid={Boolean(errors.fields.bio)}
        />
      </Field>
      <FieldActions>
        <FormMessage tone={saved ? "success" : "error"}>
          {saved ? "Saved." : errors.message}
        </FormMessage>
        <Button type="submit" size="sm" disabled={busy} className="ml-auto">
          {busy ? "Saving…" : "Save profile"}
        </Button>
      </FieldActions>
    </form>
  );
}

function PasswordForm({ user }: Readonly<{ user: CurrentUser }>) {
  const { refresh } = useAuth();
  const [form, setForm] = useState({ current_password: "", new_password: "" });
  const { errors, saved, busy, run } = useFormSubmit();
  const onChange = (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  return (
    <form
      method="post"
      className="space-y-5 pt-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          await authApi.changePassword(form);
          setForm({ current_password: "", new_password: "" });
          if (!user.has_password) await refresh();
        });
      }}
    >
      {!user.has_password && (
        <p className="text-muted-foreground">
          You sign in with Google. Set a password to also sign in with your
          email.
        </p>
      )}
      {user.has_password && (
        <Field
          label="Current"
          htmlFor="current_password"
          error={errors.fields.current_password}
        >
          <LineInput
            id="current_password"
            name="current_password"
            type="password"
            autoComplete="current-password"
            value={form.current_password}
            onChange={onChange}
            aria-invalid={Boolean(errors.fields.current_password)}
          />
        </Field>
      )}
      <Field
        label="New"
        htmlFor="new_password"
        error={errors.fields.new_password}
      >
        <LineInput
          id="new_password"
          name="new_password"
          type="password"
          autoComplete="new-password"
          value={form.new_password}
          onChange={onChange}
          placeholder="At least 8 characters"
          aria-invalid={Boolean(errors.fields.new_password)}
        />
      </Field>
      <FieldActions>
        <FormMessage tone={saved ? "success" : "error"}>
          {saved ? "Password updated." : errors.message}
        </FormMessage>
        <Button type="submit" size="sm" disabled={busy} className="ml-auto">
          {busy
            ? "Saving…"
            : user.has_password
              ? "Change password"
              : "Set password"}
        </Button>
      </FieldActions>
    </form>
  );
}

function SignInMethods({ user }: Readonly<{ user: CurrentUser }>) {
  const googleEnabled = useGoogleEnabled();
  const googleLinked = user.providers.includes("google");

  const linked = (
    <span className="inline-flex items-center gap-1.5 text-foreground">
      <Check className="h-3.5 w-3.5 text-live" /> On
    </span>
  );

  return (
    <div>
      <SectionRow
        cells={[
          "Email & password",
          user.email,
          user.has_password ? (
            linked
          ) : (
            <span className="text-muted-foreground">Off</span>
          ),
        ]}
      />
      <SectionRow
        cells={[
          "Google",
          googleLinked
            ? "Linked"
            : googleEnabled
              ? "Not linked"
              : "Not available here",
          googleLinked ? (
            linked
          ) : (
            <span className="text-muted-foreground">Off</span>
          ),
        ]}
      />
      {!googleLinked && googleEnabled && (
        <div className="pt-4 sm:w-64">
          <GoogleButton next="/account" label="Link Google account" />
        </div>
      )}
    </div>
  );
}

function AccountContent({ user }: Readonly<{ user: CurrentUser }>) {
  const { logout } = useAuth();
  const oauthError = oauthErrorMessage(useSearchParams().get("error"));

  return (
    <PageColumn>
      <PageHeader
        label="~/account"
        title={
          <span className="flex items-center gap-4">
            <UserAvatar
              src={user.profile_pic}
              name={user.name}
              className="h-12 w-12"
            />
            <span>
              {user.name}
              <span className="block text-[13px] text-muted-foreground">
                @{user.username}
                {user.role === "admin" && (
                  <Badge variant="tag" className="ml-2 align-middle">
                    admin
                  </Badge>
                )}
              </span>
            </span>
          </span>
        }
      >
        <StatusDot pulse={false}>Signed in as {user.email}</StatusDot>
      </PageHeader>

      <FormMessage className="mb-6">{oauthError}</FormMessage>

      <SectionTable columns={["Profile", "", ""]}>
        <ProfileForm user={user} />
      </SectionTable>

      <SectionTable columns={["Sign-in", "", "Status"]}>
        <SignInMethods user={user} />
      </SectionTable>

      <SectionTable
        id="password"
        columns={["Password", "", ""]}
        className="scroll-mt-8"
      >
        <PasswordForm key={String(user.has_password)} user={user} />
      </SectionTable>

      <SectionTable columns={["Session", "", ""]}>
        <div className="flex items-center justify-between pt-3">
          <p className="text-muted-foreground">Sign out on this device.</p>
          <Button variant="outline" size="sm" onClick={() => void logout("/")}>
            <LogOut /> Log out
          </Button>
        </div>
      </SectionTable>
    </PageColumn>
  );
}

export function AccountPage() {
  const { user } = useAuth();
  return (
    <RequireRole role="user" fallback={<AccountSkeleton />}>
      {user && <AccountContent user={user} />}
    </RequireRole>
  );
}
