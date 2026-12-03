import { z } from "zod";
import type { ExploreItem, ExplorePage } from "@repomind/db";

/** Explore (RM-0803, 01 §8 F4, 05 §9.2): featured repositories with ready maps. Pure; no I/O here. */

export interface ExploreCard {
  owner: string;
  name: string;
  description: string | null;
  stars: number | null;
  files: number;
  sourceFiles: number;
  imports: number;
  cycles: number;
  entryPoints: number;
  frameworks: string[];
  snapshotId: string;
  commitSha: string;
  updatedAt: string | null;
  /** The map page. */
  mapPath: string;
  /** Static SVG mini-map, cached per snapshot. */
  thumbnailPath: string;
}

export interface ExploreResult {
  items: ExploreCard[];
  nextCursor: number | null;
  frameworks: Array<{ id: string; label: string; count: number }>;
}

export interface ExploreSource {
  list(options: { framework: string | null; cursor: number | null; limit: number }): Promise<ExplorePage>;
  frameworks(): Promise<Array<{ framework: string; count: number }>>;
}

/** Display names for the engine's framework ids (05 §3.4). Unknown ids show as they are. */
export const FRAMEWORK_LABELS: Record<string, string> = {
  next: "Next.js",
  vite: "Vite",
  react: "React",
  "react-router": "React Router",
  astro: "Astro",
  expo: "Expo",
  express: "Express",
  fastify: "Fastify",
  hono: "Hono",
  nestjs: "NestJS",
  vue: "Vue",
  svelte: "Svelte",
};

export const frameworkLabel = (id: string): string => FRAMEWORK_LABELS[id] ?? id;

export const EXPLORE_PAGE_SIZE = 48;

/** `GET /-/api/v1/explore` query. Unknown params are rejected (05 §9.1). */
export const exploreQuerySchema = z.strictObject({
  framework: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{0,31}$/, "Unknown framework.")
    .optional(),
  cursor: z.coerce.number().int().min(0).max(1_000_000).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});
export type ExploreQuery = z.infer<typeof exploreQuerySchema>;

export function toExploreCard(item: ExploreItem): ExploreCard {
  const owner = encodeURIComponent(item.owner);
  const name = encodeURIComponent(item.name);
  return {
    owner: item.owner,
    name: item.name,
    description: item.description,
    stars: item.stars,
    files: item.stats.files,
    sourceFiles: item.stats.sourceFiles,
    imports: item.stats.edges,
    cycles: item.stats.cycles,
    entryPoints: item.stats.entryPoints,
    frameworks: item.stats.frameworks,
    snapshotId: item.snapshotId,
    commitSha: item.commitSha,
    updatedAt: item.finishedAt ? item.finishedAt.toISOString() : null,
    mapPath: `/${owner}/${name}?ref=explore`,
    thumbnailPath: `/-/api/v1/snapshots/${item.snapshotId}/thumbnail`,
  };
}

export async function getExplore(source: ExploreSource, query: ExploreQuery): Promise<ExploreResult> {
  const [page, frameworks] = await Promise.all([
    source.list({ framework: query.framework ?? null, cursor: query.cursor ?? null, limit: query.limit ?? EXPLORE_PAGE_SIZE }),
    source.frameworks(),
  ]);
  return {
    items: page.items.map(toExploreCard),
    nextCursor: page.nextCursor,
    frameworks: frameworks.map((f) => ({ id: f.framework, label: frameworkLabel(f.framework), count: f.count })),
  };
}
