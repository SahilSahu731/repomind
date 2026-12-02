import type { Metadata } from "next";
import { enforceCanonical, parseMapParams } from "@/lib/map/route";
import { MapShell } from "../../MapShell";

type Props = {
  params: Promise<{ owner: string; repo: string; sha: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Commit-pinned URLs are canonical to themselves (05 §10.5). */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { owner, repo, sha } = await params;
  return { title: `${owner}/${repo}@${sha.slice(0, 7)}`, alternates: { canonical: `/${owner}/${repo}/commit/${sha}` } };
}

export default async function CommitMapPage({ params, searchParams }: Props) {
  const route = await enforceCanonical(parseMapParams(await params, "commit"), await searchParams);
  return <MapShell route={route} />;
}
