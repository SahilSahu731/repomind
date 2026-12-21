import type { Metadata } from "next";
import { mapMetadata, renderMapPage } from "@/lib/map/page";

type Props = { params: Promise<{ owner: string; repo: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return mapMetadata(await params, "repo");
}

export default async function RepoMapPage({ params, searchParams }: Props) {
  return renderMapPage(await params, await searchParams, "repo");
}
