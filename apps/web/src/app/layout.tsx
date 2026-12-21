import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { Google_Sans_Flex, Source_Serif_4 } from "next/font/google";
import "@repomind/ui/tokens.css";
import "@repomind/ui/ui.css";
import "./globals.css";
import { THEME_BOOT_SCRIPT } from "@repomind/ui";
import { Providers } from "@/components/providers";
import { siteConfig } from "@/config/site";

// Google Sans Flex for all UI text; Source Serif 4 for the occasional serif accent.
// Next has no metrics for Google Sans Flex, so it can't build a size-adjusted fallback; say so
// explicitly (instead of a warning on every compile) and fall back to the system UI font.
const brandSans = Google_Sans_Flex({
  subsets: ["latin"],
  variable: "--font-brand-sans",
  display: "swap",
  adjustFontFallback: false,
  fallback: ["ui-sans-serif", "system-ui", "sans-serif"],
});
const brandSerif = Source_Serif_4({ subsets: ["latin"], variable: "--font-brand-serif", display: "swap", axes: ["opsz"] });

export const metadata: Metadata = {
  title: {
    default: "RepoMind · The import graph for AI coding agents",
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
    title: "RepoMind · The import graph for AI coding agents",
    description: siteConfig.description,
    url: siteConfig.url,
  },
  twitter: {
    card: "summary_large_image",
    title: "RepoMind · The import graph for AI coding agents",
    description: siteConfig.description,
  },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  colorScheme: "dark",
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
      <body className="rm-dark-default min-h-full bg-background text-foreground">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
