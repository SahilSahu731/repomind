import type { MetadataRoute } from "next";
import { siteConfig } from "@/config/site";

/** Crawl everything but the APIs, auth, and the embed endpoints (RM-0806). */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/-/api/", "/login", "/dashboard", "/settings", "/*/embed.svg", "/*/badge.svg", "/*/compare", "/*/pull/"], // `*` spans slashes: covers /owner/repo/embed.svg,
    },
    sitemap: `${siteConfig.url}/sitemap.xml`,
    host: siteConfig.url,
  };
}
