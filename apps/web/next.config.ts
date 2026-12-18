import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";
import createMDX from "@next/mdx";

/** The monorepo root, so Turbopack can follow workspace packages (03 §3). */
const workspaceRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");

const isProduction = process.env.NODE_ENV === "production";

const origin = (url: string | undefined): string => {
  try {
    return url ? new URL(url).origin : "";
  } catch {
    return "";
  }
};
// Graph files come from the artifact CDN; source peek reads raw.githubusercontent.com (RM-0608).
const connectSources = [
  "'self'",
  "https://api.github.com",
  "https://raw.githubusercontent.com",
  "https://*.ingest.sentry.io",
  // Projects created in a region report to ingest.us / ingest.de, which the wildcard above misses.
  "https://*.ingest.us.sentry.io",
  "https://*.ingest.de.sentry.io",
  origin(process.env.ARTIFACT_PUBLIC_BASE_URL),
  origin(process.env.NEXT_PUBLIC_POSTHOG_HOST ?? (process.env.NEXT_PUBLIC_POSTHOG_KEY ? "https://eu.i.posthog.com" : "")),
].filter(Boolean);

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProduction ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src ${connectSources.join(" ")}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isProduction ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=()",
  },
  ...(isProduction
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]
    : []),
];

/**
 * Pictures other sites embed (05 §20, 07 T8). Headers set here replace a route's own, so the
 * page policy above would otherwise loosen the one these need.
 */
const IMAGE_ROUTES = ["/:owner/:repo/embed.svg", "/:owner/:repo/badge.svg", "/-/api/v1/snapshots/:id/thumbnail"];
const imageHeaders = [{ key: "Content-Security-Policy", value: "default-src 'none'; style-src 'unsafe-inline'" }];

const privateAuthHeaders = [
  {
    key: "Cache-Control",
    value: "private, no-cache, no-store, max-age=0, must-revalidate",
  },
];

/**
 * Old marketing paths moved under `/-/` (RM-0805, 05 §10.2 rule 1). 308s keep links and rankings.
 * Trust, data controls, and support were folded into the privacy policy and the docs.
 */
export const LEGACY_REDIRECTS = [
  { source: "/privacy", destination: "/-/privacy" },
  { source: "/terms", destination: "/-/terms" },
  { source: "/status", destination: "/-/status" },
  { source: "/trust", destination: "/-/privacy#security" },
  { source: "/data-controls", destination: "/-/privacy#your-rights" },
  { source: "/support", destination: "/-/docs/faq#getting-help" },
] as const;

const nextConfig: NextConfig = {
  poweredByHeader: false,
  pageExtensions: ["ts", "tsx", "md", "mdx"],
  // A native module (PNG for OG images, RM-0806): loaded by Node, never bundled.
  serverExternalPackages: ["@resvg/resvg-js"],
  async redirects() {
    return LEGACY_REDIRECTS.map((r) => ({ ...r, permanent: true }));
  },
  // Internal packages export TypeScript source and are compiled here (03 §3.1).
  transpilePackages: ["@repomind/github", "@repomind/db", "@repomind/storage", "@repomind/ui", "@repomind/core", "@repomind/layout", "@repomind/render", "@repomind/viewer"],
  turbopack: { root: workspaceRoot },
  outputFileTracingRoot: workspaceRoot,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      ...IMAGE_ROUTES.map((source) => ({ source, headers: imageHeaders })),
      {
        source: "/login",
        headers: privateAuthHeaders,
      },
      {
        source: "/signup",
        headers: privateAuthHeaders,
      },
      {
        source: "/user/:path*",
        headers: privateAuthHeaders,
      },
      {
        source: "/api/:path*",
        headers: privateAuthHeaders,
      },
    ];
  },
};

const withMDX = createMDX({
  // Plugin names as strings so Turbopack can load them (Next 16 MDX guide).
  options: { remarkPlugins: ["remark-gfm"], rehypePlugins: ["rehype-slug"] },
});

export default withMDX(nextConfig);
