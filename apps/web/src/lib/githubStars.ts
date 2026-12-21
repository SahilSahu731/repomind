import "server-only";
import { siteConfig } from "@/config/site";

/** `owner/repo` of our own repository, from the configured GitHub link. */
export function ownRepoName(link: string = siteConfig.links.github): string | null {
  const match = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(link);
  return match ? `${match[1]}/${match[2]}` : null;
}

/**
 * Stars on our GitHub repository for the header (RM-0801), cached for 1 hour. `null` when GitHub
 * doesn't answer: the header then shows the link without a count, never an error.
 */
export async function getStarCount(): Promise<number | null> {
  const name = ownRepoName();
  if (!name || process.env.REPOMIND_E2E_MOCK_API === "1") return null;
  try {
    const res = await fetch(`https://api.github.com/repos/${name}`, {
      headers: {
        Accept: "application/vnd.github+json",
        ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
      },
      next: { revalidate: 3600, tags: ["github-stars"] },
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { stargazers_count?: unknown };
    return typeof body.stargazers_count === "number" ? body.stargazers_count : null;
  } catch {
    return null;
  }
}

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

/** Below this a count says "new project" louder than the link says "open source", so it isn't shown. */
const MIN_STARS_SHOWN = 10;

/** What the header shows next to the GitHub link, or null for the link alone. */
export function starLabel(stars: number | null): string | null {
  return stars !== null && stars >= MIN_STARS_SHOWN ? formatStars(stars) : null;
}

/** 1234 → "1.2k" (02 §13: compact numbers outside the app). */
export function formatStars(n: number): string {
  return compact.format(n).toLowerCase();
}
