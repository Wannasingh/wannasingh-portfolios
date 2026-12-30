import { describe, it, expect } from "vitest";
import { ApiError } from "@/lib/api/client";
import { oauthErrorMessage, toFormErrors } from "@/features/auth/form-errors";

describe("toFormErrors", () => {
  it("puts field errors on fields and leaves the summary empty", () => {
    const err = new ApiError(
      422,
      "validation_failed",
      "Please check the highlighted fields",
      { email: "Enter a valid email address" },
    );
    expect(toFormErrors(err)).toEqual({
      fields: { email: "Enter a valid email address" },
      message: null,
    });
  });

  it("uses the API message when there are no field errors", () => {
    const err = new ApiError(
      401,
      "invalid_credentials",
      "Email or password is incorrect",
    );
    expect(toFormErrors(err)).toEqual({
      fields: {},
      message: "Email or password is incorrect",
    });
  });

  it("explains an unreachable API", () => {
    expect(
      toFormErrors(new ApiError(502, "unreachable", "bad gateway")).message,
    ).toMatch(/not answering/);
  });
});

describe("oauthErrorMessage", () => {
  it("maps backend codes and falls back for unknown ones", () => {
    expect(oauthErrorMessage(null)).toBeNull();
    expect(oauthErrorMessage("oauth_already_linked")).toMatch(/already linked/);
    expect(oauthErrorMessage("something_new")).toMatch(/did not work/);
  });
});
