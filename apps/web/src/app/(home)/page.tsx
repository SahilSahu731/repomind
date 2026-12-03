import type { Metadata } from "next";
import { StructuredData } from "@/components/StructuredData";
import { siteConfig } from "@/config/site";
import { Hero } from "./_components/hero";
import { Demo, Everywhere, Faq, Lenses, OpenSource, Parsed, Proof } from "./_components/sections";

export const metadata: Metadata = { alternates: { canonical: "/" } };

/** The landing page (RM-0802). */
export default function HomePage() {
  const host = new URL(siteConfig.url).host;
  return (
    <>
      <StructuredData />
      <Hero host={host} />
      <Proof />
      <Lenses />
      <Demo />
      <OpenSource />
      <Everywhere host={host} />
      <Parsed />
      <Faq />
    </>
  );
}
