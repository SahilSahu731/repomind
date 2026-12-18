import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { resolvePull } from "@/lib/compare/server";
import { canonicalName } from "@/lib/map/canonical";
import { parseMapParams } from "@/lib/map/route";
import { CompareClient } from "../../compare/CompareClient";
import { CompareShell } from "../../compare/CompareShell";

/**
 * `/{owner}/{repo}/pull/{n}` (RM-1204, the public half of RM-1010): a public pull request's
 * structure diff, measured like GitHub's "Files changed" tab: from the merge base to the head.
 */

type Props = { params: Promise<{ owner: string; repo: string; number: string }> };

async function parse(params: Props["params"]) {
  const p = await params;
  const { owner, repo } = parseMapParams(p, "repo");
  if (!/^[1-9]\d{0,8}$/.test(p.number)) notFound();
  return { owner, repo, number: Number(p.number) };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { owner, repo, number } = await parse(params);
  return { title: `Pull request #${number} · ${owner}/${repo}`, robots: { index: false, follow: true } };
}

export default async function PullPage({ params }: Props) {
  const { owner, repo, number } = await parse(params);
  const canonical = await canonicalName(owner, repo);
  if (canonical && (canonical.owner !== owner || canonical.repo !== repo)) permanentRedirect(`/${canonical.owner}/${canonical.repo}/pull/${number}`);
  const github = `https://github.com/${owner}/${repo}/pull/${number}`;
  const pull = await resolvePull(owner, repo, number);
  if (pull.kind === "missing" || pull.kind === "private") {
    // Private and missing look the same, so a page never confirms a private repository exists.
    if (pull.kind === "missing" && !canonical) notFound();
    return (
      <CompareShell owner={owner} repo={repo} githubUrl={github}>
        <div className="rm-cmp-start" role="alert">
          <h1>Pull request #{number} can&rsquo;t be mapped</h1>
          <p>It doesn&rsquo;t exist, its branch is gone, or the repository isn&rsquo;t public. RepoMind maps pull requests of public repositories only.</p>
          <Link className="rm-btn rm-btn-secondary rm-btn-md" href={`/${owner}/${repo}`}>
            Open the repository&rsquo;s map
          </Link>
        </div>
      </CompareShell>
    );
  }
  if (pull.kind === "unavailable") {
    return (
      <CompareShell owner={owner} repo={repo} githubUrl={github}>
        <div className="rm-cmp-start" role="alert">
          <h1>GitHub didn&rsquo;t answer</h1>
          <p>RepoMind couldn&rsquo;t look up pull request #{number}. Try again in a minute.</p>
        </div>
      </CompareShell>
    );
  }
  const { pr, base, head } = pull;
  const state = pr.state === "merged" ? "Merged" : pr.state === "closed" ? "Closed" : pr.draft ? "Draft" : "Open";
  return (
    <CompareShell owner={owner} repo={repo} githubUrl={github}>
      <CompareClient
        owner={owner}
        repo={repo}
        kind="pull"
        title={
          <>
            {pr.title} <span className="rm-cmp-num">#{pr.number}</span>
          </>
        }
        badge={state}
        note={`${pr.author ? `${pr.author} wants to merge ` : ""}${head.label} into ${base.label}. Measured from where the branch started (${base.ref.slice(0, 7)}), like GitHub's Files changed.`}
        base={base}
        head={head}
        swapHref={null}
      />
    </CompareShell>
  );
}
