import type { Metadata } from "next";
import { mapMetadata, renderMapPage } from "@/lib/map/page";

type Props = { params: Promise<{ owner: string; repo: string; sha: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return mapMetadata(await params, "commit");
}

export default async function CommitMapPage({ params, searchParams }: Props) {
  return renderMapPage(await params, await searchParams, "commit");
}
