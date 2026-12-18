import "server-only";
import { after } from "next/server";
import { claimHeadCheck, CodedError, expireRepositoryMetadata, getStoredRef, setLatestSnapshot, setRepositoryHead } from "@repomind/db";
import { siteConfig } from "@/config/site";
import { captureServer } from "@/lib/analyticsServer";
import { apiDeps, artifactStore } from "@/lib/apiV1/deps";
import { limit } from "@/lib/apiV1/limits";
import { getRepomindDb } from "@/lib/repomindDb";
import { createEmbedHandlers } from "./handlers";
import { createEmbedService, type EmbedDeps } from "./service";

/** The real dependencies. Throws UPSTREAM_UNAVAILABLE without a database (see `apiDeps`). */
function embedDeps(): EmbedDeps {
  const api = apiDeps();
  const { db } = getRepomindDb()!;
  return {
    api,
    limiter: limit,
    defer: (work) => after(work),
    now: () => new Date(),
    // Private repositories are refused before this point; their names are never sent.
    onAnalysis: (repo) => captureServer("analysis_requested", { repo, signed_in: false, source: "embed" }),
    store: {
      getStoredRef: (id, ref) => getStoredRef(db, id, ref),
      claimHeadCheck: (id, windowMs, now) => claimHeadCheck(db, id, windowMs, now),
      setHead: (id, sha) => setRepositoryHead(db, id, sha),
      setLatest: (id, snapshotId) => setLatestSnapshot(db, id, snapshotId),
      expireMetadata: (id) => expireRepositoryMetadata(db, id),
    },
  };
}

let live: ReturnType<typeof createEmbedHandlers> | undefined;
/** One set of handlers per server, so its caches and throttles are shared by every request. */
export function embedHandlers() {
  live ??= createEmbedHandlers({
    resolve: createEmbedService(embedDeps),
    getGraph: (snapshot) => {
      const store = artifactStore();
      if (!store || !snapshot.artifactKey) throw new CodedError("UPSTREAM_UNAVAILABLE");
      return store.getGraph(snapshot.artifactKey, "public");
    },
    limiter: limit,
    siteHost: new URL(siteConfig.url).host,
    now: () => new Date(),
  });
  return live;
}
