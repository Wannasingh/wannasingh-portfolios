import Link from "next/link";

export const metadata = { title: "Admin", robots: { index: false } };

// PF-15: the admin has no separate password any more. Sign in on the site with an Admin
// account (ADMIN_EMAILS, or a role set in the database) and come back.
export default function AdminLoginPage() {
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-md flex-col justify-center gap-4 px-6">
      <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
        admin
      </p>
      <h1 className="text-2xl text-foreground">Admins sign in on the site.</h1>
      <p className="text-sm leading-relaxed text-muted-foreground">
        Your account needs the Admin role. If you are signed in and still see
        this page, it does not have it.
      </p>
      <div className="flex gap-4 font-mono text-sm">
        <Link
          href="/login?next=%2Fadmin"
          className="underline underline-offset-4"
        >
          log in
        </Link>
        <Link
          href="/"
          className="text-muted-foreground underline-offset-4 hover:underline"
        >
          home
        </Link>
      </div>
    </main>
  );
}
