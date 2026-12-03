import "server-only";
import { unstable_cache } from "next/cache";
import type { RepoGraph } from "@repomind/core/graph";
import { getRepositoryById, getSnapshotById, type SnapshotStats } from "@repomind/db";
import { escapeXml, renderDiagramSvg } from "@repomind/render";
import { getRepomindDb } from "@/lib/repomindDb";
import { artifactStore } from "@/lib/apiV1/deps";

/**
 * Images rendered from a stored graph (RM-0803, RM-0806): explore thumbnails (SVG) and map OG
 * cards (PNG). A snapshot never changes, so each image is rendered once and cached by its id.
 * Only public, ready snapshots are drawn; anything else is `null`.
 */

interface PublicSnapshot {
  owner: string;
  name: string;
  commitSha: string;
  stats: SnapshotStats | null;
  graph: RepoGraph;
}

async function loadPublicSnapshot(snapshotId: string): Promise<PublicSnapshot | null> {
  const handle = getRepomindDb();
  const store = artifactStore();
  if (!handle || !store) return null;
  const snapshot = await getSnapshotById(handle.db, snapshotId);
  if (!snapshot || snapshot.status !== "ready" || !snapshot.artifactKey) return null;
  const repo = await getRepositoryById(handle.db, snapshot.repositoryId);
  if (!repo || repo.isPrivate || repo.blockedReason) return null;
  const graph = await store.getGraph(snapshot.artifactKey, "public");
  return { owner: repo.owner, name: repo.name, commitSha: snapshot.commitSha, stats: snapshot.stats, graph };
}

/** A small folder-level map for an explore card. `theme: auto` follows the viewer's color scheme. */
export async function renderThumbnail(snap: PublicSnapshot): Promise<string> {
  return renderDiagramSvg(snap.graph, {
    items: 14,
    theme: "auto",
    width: 480,
    padding: 12,
    title: `Map of ${snap.owner}/${snap.name}`,
  });
}

export const snapshotThumbnail = (snapshotId: string): Promise<string | null> =>
  unstable_cache(
    async () => {
      const snap = await loadPublicSnapshot(snapshotId);
      return snap ? renderThumbnail(snap) : null;
    },
    ["snapshot-thumbnail", snapshotId],
    { revalidate: false },
  )();

const OG = { width: 1200, height: 630 };
const n = (v: number) => v.toLocaleString("en-US");

/** Puts a rendered diagram inside a box of the card, keeping its aspect ratio. */
export function nestSvg(svg: string, box: { x: number; y: number; width: number; height: number }): string {
  return svg.replace(/^<svg ([^>]*?)width="[^"]*" height="[^"]*"/, `<svg $1x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" preserveAspectRatio="xMidYMid meet"`);
}

/** The 1200 × 630 OG card for a map page: repo name, stats, and a real mini map (09 §7). */
export async function ogCardSvg(snap: PublicSnapshot): Promise<string> {
  const s = snap.stats ?? snap.graph.summary;
  const diagram = await renderDiagramSvg(snap.graph, { items: 18, theme: "light", padding: 8 });
  const stats = `${n(s.files)} files · ${n(s.edges)} imports · ${n(s.cycles)} ${s.cycles === 1 ? "cycle" : "cycles"} · ${n(s.entryPoints)} entry points`;
  const name = `${snap.owner}/${snap.name}`;
  const nameSize = name.length > 34 ? 40 : 52;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${OG.width}" height="${OG.height}" viewBox="0 0 ${OG.width} ${OG.height}">` +
    `<rect width="100%" height="100%" fill="#FAF9F5"/>` +
    `<rect x="40" y="196" width="1120" height="394" rx="16" fill="#FFFFFF" stroke="#E3DFD3"/>` +
    `<text x="56" y="92" font-family="Inter" font-size="${nameSize}" font-weight="600" fill="#141413">${escapeXml(name)}</text>` +
    `<text x="56" y="144" font-family="Inter" font-size="26" fill="#3D3D3A">${escapeXml(stats)}</text>` +
    `<text x="1144" y="92" text-anchor="end" font-family="Inter" font-size="24" font-weight="600" fill="#C6613F">RepoMind</text>` +
    nestSvg(diagram, { x: 56, y: 212, width: 1088, height: 362 }) +
    `</svg>`
  );
}

/** PNG bytes of the OG card, base64 so the data cache can hold them. */
export const snapshotOgPngBase64 = (snapshotId: string): Promise<string | null> =>
  unstable_cache(
    async () => {
      const snap = await loadPublicSnapshot(snapshotId);
      if (!snap) return null;
      const { renderPng } = await import("@repomind/render/png");
      return renderPng(await ogCardSvg(snap), { width: OG.width, background: "#FAF9F5" }).toString("base64");
    },
    ["snapshot-og", snapshotId],
    { revalidate: false },
  )();
