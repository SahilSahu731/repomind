/**
 * Cache tags for map pages and repo data (04 §4.1). Tag cached reads with these (`cacheTag`) so the
 * worker's revalidation call refreshes them when a snapshot is ready.
 */
/** Explore data and the sitemap's featured maps; refreshed when a featured repo's snapshot is ready. */
export const EXPLORE_CACHE_TAG = "explore";
export const repoTag = (repositoryId: string): string => `repo:${repositoryId}`;
export const repoNameTag = (owner: string, name: string): string => `repo:${owner}/${name}`.toLowerCase();
