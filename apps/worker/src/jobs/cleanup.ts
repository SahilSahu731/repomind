import { deleteSnapshotRows, listExpiredSnapshots, purgeOldRows, type Db } from "@repomind/db";
import { ArtifactNotFoundError, type ArtifactStore } from "@repomind/storage";
import type { Handler } from "../runtime/worker";

/** Daily retention (05 §5.1, RM-0508): artifacts first, then rows; safe to re-run. */

export interface CleanupResult {
  snapshots: number;
  artifacts: number;
  jobs: number;
  webhookDeliveries: number;
  auditLog: number;
}

export async function runCleanup(deps: { db: Db; store: ArtifactStore }, batch = 200): Promise<CleanupResult> {
  const out: CleanupResult = { snapshots: 0, artifacts: 0, jobs: 0, webhookDeliveries: 0, auditLog: 0 };
  for (;;) {
    const expired = await listExpiredSnapshots(deps.db, batch);
    if (expired.length === 0) break;
    const deletable: string[] = [];
    for (const s of expired) {
      if (s.artifactKey) {
        try {
          await deps.store.delete(s.artifactKey, s.isPrivate ? "private" : "public");
          out.artifacts++;
        } catch (error) {
          // A missing object is already gone; anything else keeps the row for the next run.
          if (!(error instanceof ArtifactNotFoundError)) continue;
        }
      }
      deletable.push(s.id);
    }
    out.snapshots += await deleteSnapshotRows(deps.db, deletable);
    if (deletable.length < expired.length || expired.length < batch) break;
  }
  Object.assign(out, await purgeOldRows(deps.db));
  return out;
}

export function cleanupHandler(deps: { db: Db; store: ArtifactStore }): Handler<"cleanup"> {
  return async () => ({ result: await runCleanup(deps) });
}
