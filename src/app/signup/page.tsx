import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/states";
import { SignupPage } from "@/features/auth/signup-page";

export const metadata: Metadata = {
  title: "Create an account",
  robots: { index: false },
};

export default function Page() {
  return (
    <Suspense fallback={<LoadingState />}>
      <SignupPage />
    </Suspense>
  );
}
