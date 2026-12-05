import "server-only";
import { unstable_cache } from "next/cache";
import { CodedError, listExplore, listExploreFrameworks } from "@repomind/db";
import { EXPLORE_CACHE_TAG } from "@/lib/cacheTags";
import { getRepomindDb } from "@/lib/repomindDb";
import { getExplore, type ExploreQuery, type ExploreResult, type ExploreSource } from "./explore";

export { EXPLORE_CACHE_TAG } from "./cacheTags";

function dbSource(): ExploreSource {
  const handle = getRepomindDb();
  if (!handle) throw new CodedError("UPSTREAM_UNAVAILABLE");
  return {
    list: (options) => listExplore(handle.db, options),
    frameworks: () => listExploreFrameworks(handle.db),
  };
}

/** Explore data from Postgres, cached for 1 hour per query (RM-0803). */
export function loadExplore(query: ExploreQuery): Promise<ExploreResult> {
  return unstable_cache(() => getExplore(dbSource(), query), ["explore", query.framework ?? "", String(query.cursor ?? ""), String(query.limit ?? "")], {
    revalidate: 3600,
    tags: [EXPLORE_CACHE_TAG],
  })();
}

/** Explore data, or null when the database can't be reached (the page then says so). */
export async function loadExploreOrNull(query: ExploreQuery): Promise<ExploreResult | null> {
  if (process.env.REPOMIND_E2E_MOCK_API === "1") return null;
  try {
    return await loadExplore(query);
  } catch (error) {
    console.warn("[explore] unavailable:", (error as Error).message.slice(0, 120));
    return null;
  }
}
