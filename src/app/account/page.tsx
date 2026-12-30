import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadingState } from "@/components/ui/states";
import { AccountSkeleton } from "@/features/auth/account-skeleton";
import { AccountPage } from "@/features/auth/account-page";

export const metadata: Metadata = {
  title: "Account",
  robots: { index: false },
};

export default function Page() {
  return (
    <Suspense
      fallback={
        <LoadingState label="Loading account">
          <AccountSkeleton />
        </LoadingState>
      }
    >
      <AccountPage />
    </Suspense>
  );
}
