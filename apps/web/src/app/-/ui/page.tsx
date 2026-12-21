import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Showcase } from "./Showcase";

export const metadata: Metadata = { title: "UI primitives", robots: { index: false, follow: false } };

/** Every @repomind/ui primitive in one place (RM-0601). Dev and preview only. */
export default function UiShowcasePage() {
  if (process.env.VERCEL_ENV === "production") notFound();
  return <Showcase />;
}
