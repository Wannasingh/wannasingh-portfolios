import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

// PF-15: one policy for every page. Next.js needs inline scripts (no nonce yet) and eval in
// dev only; everything else loads from this origin. Images may also come from the legacy
// https hosts above. No page can be framed, and forms only post back here.
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self'${isDev ? " ws: http://127.0.0.1:8080" : ""}`,
  // Uploaded videos stream from /media; blob: previews a file picked in the editor.
  "media-src 'self' blob:",
  "object-src 'none'",
  // PF-25: YouTube embeds only, from the privacy-enhanced (no cookie) host.
  "frame-src https://www.youtube-nocookie.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ...(isDev
    ? []
    : [
        {
          key: "Strict-Transport-Security",
          value: "max-age=63072000; includeSubDomains",
        },
      ]),
];

// Signed-in pages: never cached by a browser or proxy, never indexed.
const privateHeaders = [
  { key: "Cache-Control", value: "private, no-store" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "hebbkx1anhila5yf.public.blob.vercel-storage.com",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "iumfcywituvaklhatiol.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
      {
        protocol: "https",
        hostname: "yrajneeohlwnxtrwihyt.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
  // The /Mail keys (CLOUDFLARE_EMAIL_TOKEN, ...) are read at run time by the send-email route
  // only. They must never be listed under `env:`, which would inline them into the build and
  // its client bundles.
  output: "standalone",
  compiler: {
    // Drop log noise from production bundles but keep errors and warnings: the server routes
    // report failures (e.g. the contact mail) with console.error.
    removeConsole: process.env.NODE_ENV === "production" ? { exclude: ["error", "warn"] } : false,
  },
  // experimental.optimizeCss is off: it needs `critters`, which has unfixed advisories.
  experimental: {
    // PF-30: back/forward and revisits within 30 s reuse the page already rendered instead
    // of asking the server again; the query cache refreshes the data in the background.
    staleTimes: { dynamic: 30, static: 180 },
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      ...[
        "/admin/:path*",
        "/account/:path*",
        "/account",
        "/messages",
        "/messages/:path*",
        "/notifications",
        "/login",
        "/signup",
      ].map((source) => ({ source, headers: privateHeaders })),
    ];
  },
  // PF-21: Work, About and Contact are sections of the one-page home now.
  async redirects() {
    return [
      { source: "/portfolio", destination: "/#work", permanent: false },
      { source: "/about", destination: "/#about", permanent: false },
      { source: "/hire-me", destination: "/#contact", permanent: false },
      {
        source: "/account/password",
        destination: "/account#password",
        permanent: false,
      },
    ];
  },
  async rewrites() {
    // PF-18: the Rust backend serves /api/v1 (BACKEND_URL comes from Infisical; dev default below).
    const backend = (
      process.env.BACKEND_URL || "http://127.0.0.1:8080"
    ).replace(/\/+$/, "");
    return [
      {
        source: "/api/v1/:path*",
        destination: `${backend}/api/v1/:path*`,
      },
      {
        // PF-15: uploads live in a private R2 bucket per environment; the API streams them.
        source: "/media/:path*",
        destination: `${backend}/api/v1/media/:path*`,
      },
    ];
  },
};

export default nextConfig;
