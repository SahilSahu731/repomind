import { ImageResponse } from "next/og";
import { mapOgImage } from "@/lib/mapOgImage";

/** Per-map OG card (RM-0806, 09 §7): a real mini map with the repo name and stats. */
export const alt = "Import map of the repository, drawn by RepoMind";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
// A new snapshot shows up within an hour; each snapshot's PNG is rendered once.
export const revalidate = 3600;

export default async function Image({ params }: { params: Promise<{ owner: string; repo: string }> }) {
  const { owner, repo } = await params;
  return mapOgImage(owner, repo, ImageResponse);
}
