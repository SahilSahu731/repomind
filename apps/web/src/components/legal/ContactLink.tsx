import { siteConfig } from "@/config/site";

/**
 * The private contact for privacy, deletion, and takedown requests (08 §11). Until an address is
 * configured, it points at GitHub's private vulnerability reporting, which is not public.
 */
export function ContactLink() {
  if (siteConfig.contactEmail) return <a href={`mailto:${siteConfig.contactEmail}`}>{siteConfig.contactEmail}</a>;
  return <a href={`${siteConfig.links.github}/security/advisories/new`}>a private report on GitHub</a>;
}
