import { siteConfig } from "@/config/site";

/** The site's host (e.g. repomind.dev), so docs show the right domain in every environment. */
export function Host() {
  return <>{new URL(siteConfig.url).host}</>;
}
