import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/states";
import { AuthFormSkeleton } from "@/features/auth/auth-form-skeleton";
import { LoginPage } from "@/features/auth/login-page";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false },
};

export default function Page() {
  return (
    <Suspense
      fallback={
        <LoadingState label="Loading sign-in">
          <AuthFormSkeleton fields={2} />
        </LoadingState>
      }
    >
      <LoginPage />
    </Suspense>
  );
}
