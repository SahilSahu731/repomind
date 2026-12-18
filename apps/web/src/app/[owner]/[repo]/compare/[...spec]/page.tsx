import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { decodeSegments } from "@repomind/github";
import { compareHref, gitHubCompareUrl, parseCompareSpec } from "@/lib/compare/spec";
import { resolveCompare } from "@/lib/compare/server";
import { canonicalName } from "@/lib/map/canonical";
import { parseMapParams } from "@/lib/map/route";
import { CompareClient } from "../CompareClient";
import { CompareShell } from "../CompareShell";

/** `/{owner}/{repo}/compare/{base}...{head}` (RM-1204): GitHub's compare URL, as a structure diff. */

type Props = { params: Promise<{ owner: string; repo: string; spec: string[] }> };

async function parse(params: Props["params"]) {
  const p = await params;
  const { owner, repo } = parseMapParams(p, "repo");
  const spec = parseCompareSpec((decodeSegments(p.spec) ?? notFound()).join("/"));
  if (!spec) notFound();
  return { owner, repo, spec };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { owner, repo, spec } = await parse(params);
  const what = spec.base ? `${spec.base}${spec.threeDot ? "..." : ".."}${spec.head}` : spec.head;
  return {
    title: `Compare ${what} · ${owner}/${repo}`,
    description: `How the structure of ${owner}/${repo} changed in ${what}: files, imports, packages, cycles, and the problems introduced.`,
    // One indexable page per repository (09 §7).
    robots: { index: false, follow: true },
  };
}

export default async function ComparePage({ params }: Props) {
  const { owner, repo, spec } = await parse(params);
  const canonical = await canonicalName(owner, repo);
  if (canonical && (canonical.owner !== owner || canonical.repo !== repo)) permanentRedirect(compareHref(canonical.owner, canonical.repo, spec.base, spec.head, spec.threeDot));
  const { base, head, note } = await resolveCompare(owner, repo, spec);
  return (
    <CompareShell owner={owner} repo={repo} githubUrl={gitHubCompareUrl(owner, repo, spec)}>
      <CompareClient
        owner={owner}
        repo={repo}
        kind="compare"
        title={
          <>
            <code>{base.label}</code>
            <span aria-hidden="true">{spec.threeDot ? " … " : " .. "}</span>
            <span className="sr-only"> compared with </span>
            <code>{head.label}</code>
          </>
        }
        note={note}
        base={base}
        head={head}
        swapHref={spec.base ? compareHref(owner, repo, spec.head, spec.base, spec.threeDot) : null}
      />
    </CompareShell>
  );
}
