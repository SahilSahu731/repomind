/**
 * The docs (RM-0804): order, titles, and descriptions. Each slug has `src/content/docs/{slug}.mdx`.
 * Every claim in them must match 01 and 05; update both in the same change.
 */
export interface DocPage {
  slug: string;
  title: string;
  description: string;
  section: "Basics" | "Agents and CLI" | "Reference";
}

export const DOCS: readonly DocPage[] = [
  {
    slug: "getting-started",
    title: "Getting started",
    description: "Swap github.com for RepoMind in a repository URL and get its import map. Every URL shape, explained.",
    section: "Basics",
  },
  {
    slug: "coding-agents",
    title: "Coding agents (MCP)",
    description: "Give Claude Code, Cursor or VS Code the exact import graph: set up the MCP server, the eight tools, and sessions.",
    section: "Agents and CLI",
  },
  {
    slug: "health-checks",
    title: "Health checks",
    description: "The problems RepoMind flags when a change introduces them: cycles, broken imports, layer violations, oversized and unused files.",
    section: "Agents and CLI",
  },
  {
    slug: "cli",
    title: "CLI and CI",
    description: "Every repomind command and option, exit codes, and a GitHub Actions workflow that fails on new cycles and broken imports.",
    section: "Agents and CLI",
  },
  {
    slug: "reading-the-map",
    title: "Reading the map",
    description: "What the boxes, arrows, colors, and badges on a RepoMind map mean, and how to move around it.",
    section: "Basics",
  },
  {
    slug: "compare",
    title: "Comparing versions",
    description: "What changed in the structure between two branches, tags or commits, or in a pull request: files, imports, packages, cycles, and the problems introduced.",
    section: "Basics",
  },
  {
    slug: "embeds",
    title: "README embeds and badges",
    description: "Put a map of your repository in its README: every option, light and dark mode, and when the picture updates.",
    section: "Basics",
  },
  {
    slug: "accuracy-and-limits",
    title: "Accuracy and limits",
    description: "What the RepoMind engine resolves, the diagnostics it reports, .repomind.yml analysis hints, and hosted limits.",
    section: "Reference",
  },
  {
    slug: "privacy-and-data",
    title: "Privacy and data",
    description: "What RepoMind keeps when it maps a repository (no source code), for how long, and how to remove it.",
    section: "Reference",
  },
  {
    slug: "faq",
    title: "FAQ",
    description: "Short answers about RepoMind: languages, private repositories, cost, accuracy, and getting help.",
    section: "Reference",
  },
];

export const docBySlug = (slug: string): DocPage | undefined => DOCS.find((d) => d.slug === slug);
