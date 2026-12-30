// How auth forms turn API failures into field errors and one summary line.

import { ApiError } from "@/lib/api/client";

export interface FormErrors {
  fields: Record<string, string>;
  message: string | null;
}

export const NO_ERRORS: FormErrors = { fields: {}, message: null };

export function toFormErrors(error: unknown): FormErrors {
  if (error instanceof ApiError) {
    if (error.unreachable)
      return {
        fields: {},
        message: "The API is not answering. Try again in a moment.",
      };
    const hasFields = Object.keys(error.fields).length > 0;
    return { fields: error.fields, message: hasFields ? null : error.message };
  }
  return { fields: {}, message: "Something went wrong. Please try again." };
}

/** Codes the Google callback puts in `?error=`. */
const OAUTH_MESSAGES: Record<string, string> = {
  oauth_not_configured: "Sign-in with Google is not set up here yet.",
  oauth_state: "That sign-in link expired. Please try again.",
  oauth_rejected: "Google sign-in was cancelled or did not complete.",
  oauth_unverified_email: "Google has not verified that email address.",
  oauth_already_linked:
    "That Google account is already linked to another account.",
  oauth_email_in_use:
    "An account with a password already uses this e-mail. Log in with your password, then link Google from your account page.",
};

export function oauthErrorMessage(code: string | null): string | null {
  if (!code) return null;
  return OAUTH_MESSAGES[code] ?? "Sign-in with Google did not work.";
}
