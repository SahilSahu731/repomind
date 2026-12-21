import type { Metadata } from "next";
import Privacy from "@/content/legal/privacy.mdx";
import { LegalArticle } from "../../_components/legal/LegalArticle";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "What RepoMind stores, who processes it, how long we keep it, and how to delete it. We don't store source code.",
  alternates: { canonical: "/-/privacy" },
};

export default function PrivacyPage() {
  return (
    <LegalArticle title="Privacy policy" intro="What we store, why, for how long, and what you can do about it." updated="2026-12-03">
      <Privacy />
    </LegalArticle>
  );
}
