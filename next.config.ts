import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
      {
        protocol: "https",
        hostname: "media.wannasingh.dev",
        pathname: "/**",
      },
    ],
  },
  env: {
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_PORT: process.env.SMTP_PORT,
    SMTP_SECURE: process.env.SMTP_SECURE,
    SMTP_USER: process.env.SMTP_USER,
    SMTP_PASS: process.env.SMTP_PASS,
    EMAIL_FROM: process.env.EMAIL_FROM,
    EMAIL_TO: process.env.EMAIL_TO,
  },
  output: "standalone",
  compiler: {
    removeConsole: process.env.NODE_ENV === "production",
  },
  experimental: {
    optimizeCss: true,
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
      {
        source: "/media-assets/:path*",
        destination: "https://media.wannasingh.dev/:path*",
      },
    ];
  },
};

export default nextConfig;
