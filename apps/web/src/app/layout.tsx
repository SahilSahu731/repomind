import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { Inter, Source_Serif_4 } from "next/font/google";
import "@repomind/ui/tokens.css";
import "@repomind/ui/ui.css";
import "./globals.css";
import { THEME_BOOT_SCRIPT } from "@repomind/ui";
import { Providers } from "@/components/providers";
import { siteConfig } from "@/config/site";

// Anthropic Sans / Anthropic Serif are proprietary and not distributed.
// They are used first if installed locally; these open fonts are the shipped fallback.
const brandSans = Inter({ subsets: ["latin"], variable: "--font-brand-sans", display: "swap" });
const brandSerif = Source_Serif_4({ subsets: ["latin"], variable: "--font-brand-serif", display: "swap", axes: ["opsz"] });

export const metadata: Metadata = {
  title: {
    default: "RepoMind — Understand Any GitHub Codebase Faster",
    template: "%s · RepoMind",
  },
  description: siteConfig.description,
  metadataBase: new URL(siteConfig.url),
  applicationName: siteConfig.name,
  keywords: siteConfig.keywords,
  authors: [{ name: siteConfig.name, url: siteConfig.url }],
  creator: siteConfig.name,
  publisher: siteConfig.name,
  category: "technology",
  classification: "Developer tools",
  referrer: "origin-when-cross-origin",
  formatDetection: { email: false, address: false, telephone: false },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    type: "website",
    siteName: siteConfig.name,
    locale: siteConfig.locale,
    title: "RepoMind — Understand Any GitHub Codebase Faster",
    description: siteConfig.description,
    url: siteConfig.url,
  },
  twitter: {
    card: "summary_large_image",
    title: "RepoMind — Understand Any GitHub Codebase Faster",
    description: siteConfig.description,
  },
};

export const viewport: Viewport = {
  themeColor: "#faf9f5",
  colorScheme: "light",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      // The marketing layout adds a motion class before hydration (see MotionRoot).
      suppressHydrationWarning
      className={`${GeistSans.variable} ${GeistMono.variable} ${brandSans.variable} ${brandSerif.variable} h-full antialiased`}
    >
      <head>
        {/* Apply the stored theme before first paint (no flash). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-full bg-background text-foreground">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
