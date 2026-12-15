import type { Viewport } from "next";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteNav } from "@/components/site/SiteNav";
import { formatStars, getStarCount } from "@/lib/githubStars";

export const viewport: Viewport = { themeColor: "#000000", colorScheme: "dark" };

/** The home page's frame: a black hero band under the nav, dark content, a black footer. */
export default async function HomeLayout({ children }: { children: React.ReactNode }) {
  const stars = await getStarCount();
  return (
    <div className="hm-root font-hm min-h-screen overflow-x-clip bg-black text-ink antialiased selection:bg-gold-2/50 selection:text-ink">
      <a
        href="#main-content"
        className="sr-only z-[60] rounded-full bg-cream px-4 py-2 font-medium text-coal focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <SiteNav stars={stars === null ? null : formatStars(stars)} tone="dark" />
      <main id="main-content">{children}</main>
      <SiteFooter cta={false} />
    </div>
  );
}
