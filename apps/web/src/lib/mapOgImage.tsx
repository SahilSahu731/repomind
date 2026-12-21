import "server-only";
import type { ImageResponse } from "next/og";
import { getLatestReadySnapshot, getRepositoryByFullName } from "@repomind/db";
import { getRepomindDb } from "@/lib/repomindDb";
import { snapshotOgPngBase64 } from "@/lib/snapshotImages";

const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;

/** The newest ready snapshot of a public, unblocked repository, or null. */
async function latestPublicSnapshotId(owner: string, repo: string): Promise<string | null> {
  if (process.env.REPOMIND_E2E_MOCK_API === "1") return null;
  const handle = getRepomindDb();
  if (!handle) return null;
  try {
    const row = await getRepositoryByFullName(handle.db, owner, repo);
    if (!row || row.isPrivate || row.blockedReason) return null;
    return (await getLatestReadySnapshot(handle.db, row.id))?.id ?? null;
  } catch {
    return null;
  }
}

/**
 * The map card for `owner/repo` (RM-0806): the snapshot's rendered PNG when there is a public
 * map, else a plain branded card with the name, so a shared link always has an image.
 */
export async function mapOgImage(owner: string, repo: string, Image: typeof ImageResponse): Promise<Response> {
  const valid = OWNER.test(owner) && REPO.test(repo) && repo !== "." && repo !== "..";
  const snapshotId = valid ? await latestPublicSnapshotId(owner, repo) : null;
  if (snapshotId) {
    try {
      const png = await snapshotOgPngBase64(snapshotId);
      if (png) return new Response(Buffer.from(png, "base64"), { headers: { "Content-Type": "image/png" } });
    } catch (error) {
      console.warn("[og] map card failed, using the fallback:", (error as Error).message.slice(0, 120));
    }
  }
  const name = valid ? `${owner}/${repo}` : "RepoMind";
  return new Image(
    (
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: "100%", height: "100%", padding: 64, background: "#FAF9F5", color: "#141413" }}>
        <div style={{ display: "flex", fontSize: 30, fontWeight: 700, color: "#C6613F" }}>RepoMind</div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: name.length > 34 ? 56 : 72, fontWeight: 700, letterSpacing: -2 }}>{name}</div>
          <div style={{ display: "flex", marginTop: 20, fontSize: 32, color: "#3D3D3A" }}>Architecture map, computed from real imports</div>
        </div>
        <div style={{ display: "flex", fontSize: 24, color: "#6B6A63" }}>Swap github.com for RepoMind in any repository URL</div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
