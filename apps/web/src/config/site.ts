const configuredUrl =
  process.env.NEXT_PUBLIC_SITE_URL ?? process.env.NEXTAUTH_URL ?? "http://localhost:3000";

export const siteConfig = {
  name: "RepoMind",
  shortName: "RepoMind",
  tagline: "Understand the code before you change it.",
  description:
    "The exact import graph of your repository for AI coding agents: an MCP server, live structural change tracking and health checks that flag the cycles and broken imports a change introduces. Plus interactive maps of any public GitHub repository.",
  url: configuredUrl.replace(/\/$/, ""),
  locale: "en_US",
  keywords: [
    "MCP server",
    "AI coding agent",
    "Claude Code",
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
    "Live import graph for AI coding agents over MCP",
    "Checks for new cycles and broken imports in CI",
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
