import type { Viewport } from "next";
import { Instrument_Serif } from "next/font/google";
import { LandingNav } from "./_components/chrome/LandingNav";
import { LandingFooter } from "./_components/chrome/LandingFooter";
import { ScrollProgress } from "./_components/motion/ScrollProgress";
import { MOTION_BOOT, MotionRoot } from "./_components/motion/MotionRoot";
import "./styles/base.css";
import "./styles/motion.css";
import "./styles/chrome.css";
import "./styles/hero.css";
import "./styles/demo.css";
import "./styles/sections.css";
import "./styles/about.css";
import "./styles/effects.css";

const serif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--lx-serif",
  display: "swap",
});

export const viewport: Viewport = { themeColor: "#000000", colorScheme: "dark" };

export default function LandingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`lx ${serif.variable}`}>
      {/* Set the motion class before first paint so scroll reveals never flash. */}
      <script dangerouslySetInnerHTML={{ __html: MOTION_BOOT }} />
      <a href="#main-content" className="lx-skip">
        Skip to content
      </a>
      <div className="lx-wash" aria-hidden="true" />
      <MotionRoot />
      <ScrollProgress />
      <LandingNav />
      <main id="main-content">{children}</main>
      <LandingFooter />
    </div>
  );
}
