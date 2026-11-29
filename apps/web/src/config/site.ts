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
    "repository intelligence",
    "codebase documentation",
    "engineering productivity",
  ],
  features: [
    "Interactive file dependency maps",
    "Entry points, cycles, and hotspots",
    "Architecture summaries on pull requests",
    "Self-updating README diagrams",
  ],
  links: {
    github: "https://github.com/SahilSahu731/repomind",
    creator: "https://github.com/SahilSahu731",
  },
};

export type SiteConfig = typeof siteConfig;
