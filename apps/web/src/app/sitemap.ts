import type { MetadataRoute } from "next";
import { siteConfig } from "@/config/site";
import { DOCS } from "@/content/docs/registry";
import { loadExploreOrNull } from "@/lib/exploreServer";

/** Featured maps appear as their snapshots refresh. */
export const revalidate = 3600;

/** Marketing pages, docs, explore, and every featured map (RM-0806, 09 §7). */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const url = (path: string) => `${siteConfig.url}${path}`;
  const pages: MetadataRoute.Sitemap = [
    { url: url("/"), changeFrequency: "weekly", priority: 1 },
    { url: url("/explore"), changeFrequency: "daily", priority: 0.9 },
    { url: url("/about"), changeFrequency: "monthly", priority: 0.5 },
    { url: url("/-/docs"), changeFrequency: "monthly", priority: 0.6 },
    ...DOCS.map((d) => ({ url: url(`/-/docs/${d.slug}`), changeFrequency: "monthly" as const, priority: 0.6 })),
    { url: url("/-/privacy"), changeFrequency: "yearly", priority: 0.2 },
    { url: url("/-/terms"), changeFrequency: "yearly", priority: 0.2 },
    { url: url("/-/status"), changeFrequency: "daily", priority: 0.2 },
  ];
  // Without a database (builds, outages) the sitemap still lists the static pages.
  const featured = await loadExploreOrNull({ limit: 200 });
  const maps: MetadataRoute.Sitemap = (featured?.items ?? []).map((c) => ({
    url: url(`/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.name)}`),
    ...(c.updatedAt ? { lastModified: new Date(c.updatedAt) } : {}),
    changeFrequency: "weekly",
    priority: 0.8,
  }));
  return [...pages, ...maps];
}
