import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/states";
import { AuthFormSkeleton } from "@/features/auth/auth-form-skeleton";
import { SignupPage } from "@/features/auth/signup-page";

export const metadata: Metadata = {
  title: "Create an account",
  robots: { index: false },
};

export default function Page() {
  return (
    <Suspense
      fallback={
        <LoadingState label="Loading sign-up">
          <AuthFormSkeleton fields={4} />
        </LoadingState>
      }
    >
      <SignupPage />
    </Suspense>
  );
}
