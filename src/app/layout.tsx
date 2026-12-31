import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "@/app/globals.css";
import { Toaster } from "sonner";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { AppShell } from "@/components/layout/app-shell";
import { BarDivider } from "@/components/layout/icon-button";
import { SiteNav } from "@/components/layout/site-nav";
import { ThemeMenu } from "@/components/layout/theme-menu";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AccountMenu } from "@/features/auth/account-menu";
import { InboxLinks } from "@/features/notifications/inbox-links";
import { UnreadProvider } from "@/features/notifications/unread-context";
import { AuthProvider } from "@/features/auth/auth-context";
import { SiteTerminal } from "@/features/terminal/site-terminal";
import { QueryProvider } from "@/components/providers/query-provider";
import { serverGet, sessionCookie } from "@/lib/api/server";
import { ApiError } from "@/lib/api/client";
import type { CurrentUser, InitialSession, UnreadCounts } from "@/lib/api/types";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

import { db } from "@/app/lib/api-client";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  let title = "Wannasingh Portfolio";
  let description = "Full Stack Developer & Oracle DB Architect";

  try {
    const { data: settings } = await db
      .from("system_settings")
      .select("site_title, site_description")
      .single().execute();

    if (settings) {
      title = settings.site_title || title;
      description = settings.site_description || description;
    }
  } catch (e) {
    console.warn(
      "Failed to fetch metadata settings at build/render time, using defaults:",
      e,
    );
  }

  return {
    title: {
      default: title,
      template: `%s | ${title}`,
    },
    description: description,
    icons: [
      {
        rel: "icon",
        url: "/favicon.ico",
      },
    ],
  };
}

/**
 * PF-30: who is signed in, read on the server with the first page load and streamed to the
 * browser (never awaited here, so it does not hold back the page). The account icon and
 * badges fill in as soon as it arrives, with no /auth/me round trip from the browser.
 * No cookie: signed out, no call at all. API down: user undefined, the browser asks itself.
 * Never rejects.
 */
async function initialSession(): Promise<InitialSession> {
  if (!(await sessionCookie())) return { user: null };
  const [me, unread] = await Promise.allSettled([
    serverGet<{ user: CurrentUser }>("/auth/me"),
    serverGet<UnreadCounts>("/me/unread"),
  ]);
  if (me.status === "rejected") {
    const signedOut = me.reason instanceof ApiError && me.reason.status === 401;
    return { user: signedOut ? null : undefined };
  }
  return { user: me.value.user, unread: unread.status === "fulfilled" ? unread.value : undefined };
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const session = initialSession();
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${inter.className} ${inter.variable} ${mono.variable} min-h-screen bg-background text-foreground antialiased`}
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="ink"
          themes={["ink", "paper", "blueprint", "terminal"]}
          enableSystem={false}
          disableTransitionOnChange
        >
          <QueryProvider>
          <AuthProvider session={session}>
            <UnreadProvider session={session}>
              <TooltipProvider delayDuration={200}>
                <AppShell
                  bar={
                    <SiteTerminal
                      actions={
                        <>
                          <SiteNav />
                          <BarDivider />
                          <ThemeMenu />
                          <InboxLinks />
                          <AccountMenu />
                        </>
                      }
                    />
                  }
                >
                  {children}
                </AppShell>
              </TooltipProvider>
            </UnreadProvider>
          </AuthProvider>
          </QueryProvider>
          <Toaster richColors position="bottom-right" />
        </ThemeProvider>
      </body>
    </html>
  );
}
