import type { Metadata } from "next";
import { enforceCanonical, parseMapParams } from "@/lib/map/route";
import { MapShell } from "./MapShell";

type Props = { params: Promise<{ owner: string; repo: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { owner, repo } = await params;
  return { title: `${owner}/${repo}`, alternates: { canonical: `/${owner}/${repo}` } };
}

export default async function RepoMapPage({ params, searchParams }: Props) {
  const route = await enforceCanonical(parseMapParams(await params, "repo"), await searchParams);
  return <MapShell route={route} />;
}
