import type { Metadata } from "next";
import Link from "next/link";
import { permanentRedirect } from "next/navigation";
import { AccountMenu } from "@/components/AccountMenu";
import { Logo } from "@/components/site/Logo";
import { siteConfig } from "@/config/site";
import { canonicalName } from "@/lib/map/canonical";
import { parseMapParams } from "@/lib/map/route";
import { EmbedBuilder } from "./EmbedBuilder";
import "../map.css";
import "./embed.css";

/** Embed builder (RM-0904): options on the left; the snippet and a README preview on the right. */

type Props = { params: Promise<{ owner: string; repo: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { owner, repo } = parseMapParams(await params, "repo");
  return {
    title: `Add ${owner}/${repo} to your README`,
    description: `A self-updating architecture map and badges for the ${owner}/${repo} README.`,
    alternates: { canonical: `/${owner}/${repo}/embed` },
    robots: { index: false, follow: true },
  };
}

export default async function EmbedPage({ params }: Props) {
  const { owner, repo } = parseMapParams(await params, "repo");
  const canonical = await canonicalName(owner, repo);
  if (canonical && (canonical.owner !== owner || canonical.repo !== repo)) permanentRedirect(`/${canonical.owner}/${canonical.repo}/embed`);
  return (
    <main className="rm-map-shell rm-dark-default">
      <header className="rm-map-head">
        <Link href="/" className="rm-map-home" aria-label="RepoMind home">
          <Logo size={20} />
        </Link>
        <div className="rm-map-titlewrap">
          <p className="rm-map-title">
            {owner} <span aria-hidden="true">/</span> <strong>{repo}</strong>
          </p>
        </div>
        <div className="rm-map-actions">
          <Link className="rm-btn rm-btn-secondary rm-btn-sm" href={`/${owner}/${repo}`}>
            Back to the map
          </Link>
          <AccountMenu />
        </div>
      </header>
      <div className="rm-embed">
        <div className="rm-embed-intro">
          <h1>Add it to your README</h1>
          <p>
            A map and badges that update themselves when the default branch changes.{" "}
            <Link href="/-/docs/embeds">How embeds work</Link>
          </p>
        </div>
        <EmbedBuilder owner={owner} repo={repo} site={siteConfig.url} />
      </div>
    </main>
  );
}
