const configuredUrl =
  process.env.NEXT_PUBLIC_SITE_URL ?? process.env.NEXTAUTH_URL ?? "http://localhost:3000";

export const siteConfig = {
  name: "RepoMind",
  shortName: "RepoMind",
  tagline: "Understand the code before you change it.",
  description:
    "Swap github.com for RepoMind in any repository URL to get an interactive map of how its files depend on each other, computed from the real import statements.",
  url: configuredUrl.replace(/\/$/, ""),
  locale: "en_US",
  keywords: [
    "GitHub repository analyzer",
    "import graph",
    "software architecture map",
    "code dependency graph",
    "developer onboarding",
    "visualize dependencies",
    "codebase documentation",
    "engineering productivity",
  ],
  features: [
    "Interactive file dependency maps",
    "Entry points, cycles, and hotspots",
    "Architecture summaries on pull requests",
    "Self-updating README diagrams",
  ],
  /** Where privacy, deletion, and takedown requests go (08 §11). Empty until configured. */
  contactEmail: process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? "",
  links: {
    github: "https://github.com/SahilSahu731/repomind",
    creator: "https://github.com/SahilSahu731",
    /** Social handles, filled in once claimed (RM-0002). Empty values are not shown. */
    social: {
      X: process.env.NEXT_PUBLIC_SOCIAL_X ?? "",
      Bluesky: process.env.NEXT_PUBLIC_SOCIAL_BLUESKY ?? "",
    } as Record<string, string>,
  },
};

export type SiteConfig = typeof siteConfig;
