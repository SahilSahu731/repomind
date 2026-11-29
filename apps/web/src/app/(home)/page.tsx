import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { parseGitHubRepository, repoMindPath } from "@repomind/github";
import { StructuredData } from "@/components/StructuredData";
import { siteConfig } from "@/config/site";

const EXAMPLE_REPOSITORY = "https://github.com/vercel/next.js";

/** Temporary home page while the product is rebuilt (RM-0003). Replaced in S08. */
export default function HomePage() {
  const example = parseGitHubRepository(EXAMPLE_REPOSITORY);
  const host = new URL(siteConfig.url).host;
  return (
    <div className="editorial-home">
      <StructuredData />
      <section className="editorial-container flex min-h-[70vh] flex-col items-start justify-center gap-6 py-24">
        <p className="editorial-eyebrow">Under construction</p>
        <h1 className="max-w-3xl font-serif text-5xl leading-[1.02] tracking-[-0.04em] sm:text-7xl">
          RepoMind is being rebuilt.
        </h1>
        <p className="max-w-2xl text-lg leading-8 text-[#3d3d3a]">
          Swap <code className="editorial-mono">github.com</code> for RepoMind in any repository URL and get an
          interactive map of how its files depend on each other — computed from the real import statements, not
          guessed.
        </p>
        {example ? (
          <p className="editorial-mono text-sm text-[#3d3d3a]" aria-label="URL swap example">
            github.com/{example.owner}/{example.repo} → {host}
            {repoMindPath(example)}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-3">
          <a
            href={siteConfig.links.github}
            target="_blank"
            rel="noreferrer"
            className="editorial-button inline-flex h-12 items-center gap-2 px-6 text-sm font-medium text-[#faf9f5]"
          >
            Follow progress on GitHub <ArrowUpRight size={16} aria-hidden="true" />
          </a>
          <Link href="/about" className="editorial-text-link inline-flex h-12 items-center px-2 text-sm font-medium">
            About the project
          </Link>
        </div>
      </section>
    </div>
  );
}
