import type { Metadata } from "next";
import { parseMapParams } from "@/lib/map/route";
import { CompareForm } from "./CompareForm";
import { CompareShell } from "./CompareShell";

type Props = { params: Promise<{ owner: string; repo: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { owner, repo } = parseMapParams(await params, "repo");
  return { title: `Compare · ${owner}/${repo}`, robots: { index: false, follow: true } };
}

/** `/{owner}/{repo}/compare`: pick two refs (RM-1204). */
export default async function CompareStartPage({ params }: Props) {
  const { owner, repo } = parseMapParams(await params, "repo");
  return (
    <CompareShell owner={owner} repo={repo} githubUrl={`https://github.com/${owner}/${repo}/compare`}>
      <div className="rm-cmp-start">
        <h1>Compare the structure of two versions</h1>
        <p>
          See which files, imports and packages changed between two branches, tags or commits, and which import cycles or broken imports appeared. On GitHub, any{" "}
          <code>compare/a...b</code> or <code>pull/123</code> link works here too: change <code>github.com</code> in the address.
        </p>
        <CompareForm owner={owner} repo={repo} />
      </div>
    </CompareShell>
  );
}
