import { Inter, Instrument_Serif } from "next/font/google";
import { LandingNav } from "./_components/LandingNav";
import { LandingFooter } from "./_components/LandingFooter";
import { ScrollProgress } from "./_components/ScrollProgress";
import "./landing.css";

const inter = Inter({ subsets: ["latin"], variable: "--lx-inter", display: "swap" });
const serif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--lx-serif",
  display: "swap",
});

export default function LandingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`lx ${inter.variable} ${serif.variable}`}>
      <a href="#main-content" className="lx-skip">
        Skip to content
      </a>
      <ScrollProgress />
      <LandingNav />
      <main id="main-content">{children}</main>
      <LandingFooter />
    </div>
  );
}
