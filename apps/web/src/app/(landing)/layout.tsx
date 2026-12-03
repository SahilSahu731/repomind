import type { Viewport } from "next";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteNav } from "@/components/site/SiteNav";
import { formatStars, getStarCount } from "@/lib/githubStars";
import { MOTION_BOOT, MotionRoot } from "./_components/motion/MotionRoot";
import "./styles/base.css";
import "./styles/motion.css";
import "./styles/chrome.css";
import "./styles/hero.css";
import "./styles/sections.css";
import "./styles/about.css";
import "./styles/effects.css";
import "./styles/prose.css";
import "./styles/explore.css";
import "./styles/landing.css";

export const viewport: Viewport = { themeColor: "#ffffff", colorScheme: "light" };

/** The frame for every marketing, explore, docs, and legal page (RM-0801): white pages, black footer. */
export default async function LandingLayout({ children }: { children: React.ReactNode }) {
  const stars = await getStarCount();
  return (
    <div className="lx rm-light hm-root font-hm">
      {/* Set the motion class before first paint so scroll reveals never flash. */}
      <script dangerouslySetInnerHTML={{ __html: MOTION_BOOT }} />
      <a href="#main-content" className="lx-skip">
        Skip to content
      </a>
      <MotionRoot />
      <SiteNav stars={stars === null ? null : formatStars(stars)} />
      <main id="main-content">{children}</main>
      <SiteFooter />
    </div>
  );
}
