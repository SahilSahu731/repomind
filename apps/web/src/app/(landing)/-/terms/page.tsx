import type { Metadata } from "next";
import Terms from "@/content/legal/terms.mdx";
import { LegalArticle } from "../../_components/legal/LegalArticle";

export const metadata: Metadata = {
  title: "Terms of service",
  description: "The terms for using RepoMind: fair use, no warranty, and how repository owners can ask for maps to be removed.",
  alternates: { canonical: "/-/terms" },
};

export default function TermsPage() {
  return (
    <LegalArticle title="Terms of service" intro="Fair use, no warranty, and takedowns, in plain words." updated="2026-12-03">
      <Terms />
    </LegalArticle>
  );
}
