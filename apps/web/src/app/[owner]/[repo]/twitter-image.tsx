import { ImageResponse } from "next/og";
import { mapOgImage } from "@/lib/mapOgImage";

/** Same card as `opengraph-image`, so links on X show the map too (RM-0806). */
export const alt = "Import map of the repository, drawn by RepoMind";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const revalidate = 3600;

export default async function Image({ params }: { params: Promise<{ owner: string; repo: string }> }) {
  const { owner, repo } = await params;
  return mapOgImage(owner, repo, ImageResponse);
}
