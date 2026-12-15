import type { Metadata } from "next";
import { StructuredData } from "@/components/StructuredData";
import { siteConfig } from "@/config/site";
import { Ci, Compare, FinalCta, Flags, Hero, HowItWorks, Live, Problem, Tools } from "./_components/agents";
import { Demo, Everywhere, Faq, Lenses, OpenSource, Parsed, Proof } from "./_components/sections";

export const metadata: Metadata = { alternates: { canonical: "/" } };

/** The landing page (RM-0802; agent-era rewrite, RM-1810). */
export default function HomePage() {
  const host = new URL(siteConfig.url).host;
  return (
    <>
      <StructuredData />
      <Hero host={host} />
      <Problem />
      <HowItWorks />
      <Tools />
      <Flags />
      <Live />
      <Lenses />
      <Demo />
      <Ci />
      <Proof />
      <Compare />
      <Everywhere host={host} />
      <Parsed />
      <OpenSource />
      <Faq />
      <FinalCta />
    </>
  );
}
