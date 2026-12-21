"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo, useState } from "react";
import { parseGitHubRepository, repoMindPath } from "@repomind/github";
import type { ExploreCard } from "@/lib/explore";
import { track } from "@/lib/analytics";
import { StarGlyph } from "../_components/icons/Glyphs";

const n = (v: number) => v.toLocaleString("en-US");
const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

/** Cards whose `owner/repo` or description contain every word of the query. */
export function filterCards(cards: ExploreCard[], query: string): ExploreCard[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return cards;
  return cards.filter((c) => {
    const hay = `${c.owner}/${c.name} ${c.description ?? ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/**
 * The search box and card grid (RM-0803). Typing filters the cards and is kept in `?q=`;
 * Enter on `owner/repo` or a GitHub URL that isn't in the list opens that repository's map.
 */
export function ExploreGrid({ cards }: { cards: ExploreCard[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const id = useId();
  const shown = useMemo(() => filterCards(cards, query), [cards, query]);

  // Keep the query in the URL without adding history entries.
  useEffect(() => {
    const t = window.setTimeout(() => {
      const next = new URLSearchParams(window.location.search);
      if (query.trim()) next.set("q", query.trim());
      else next.delete("q");
      const search = next.toString();
      const url = `${window.location.pathname}${search ? `?${search}` : ""}`;
      if (url !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(null, "", url);
    }, 250);
    return () => window.clearTimeout(t);
  }, [query]);

  return (
    <>
      <form
        className="lx-explore-search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          const repo = parseGitHubRepository(query);
          const exact = repo && cards.find((c) => `${c.owner}/${c.name}`.toLowerCase() === `${repo.owner}/${repo.repo}`.toLowerCase());
          if (exact) router.push(exact.mapPath);
          else if (repo) router.push(`${repoMindPath(repo)}?ref=explore`);
          else if (shown.length === 1) router.push(shown[0]!.mapPath);
        }}
      >
        <label htmlFor={id} className="sr-only">
          Search featured maps, or enter a GitHub repository
        </label>
        <input
          id={id}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search, or paste owner/repo or a GitHub URL"
          autoComplete="off"
          spellCheck={false}
          aria-describedby={`${id}-count`}
        />
        <button type="submit" className="lx-btn lx-explore-go">
          Map it
        </button>
      </form>
      <p id={`${id}-count`} className="lx-explore-count" aria-live="polite">
        {query.trim()
          ? `${n(shown.length)} of ${n(cards.length)} maps match. Press Enter to map “${query.trim()}”.`
          : `${n(cards.length)} maps`}
      </p>

      {shown.length > 0 ? (
        <ul className="lx-explore-grid">
          {shown.map((c) => (
            <li key={`${c.owner}/${c.name}`} className="lx-explore-card">
              <Link
                href={c.mapPath}
                className="lx-explore-link"
                onClick={() => track("explore_card_clicked", { repo: `${c.owner}/${c.name}` })}
              >
                <span className="lx-explore-thumb">
                  {/* eslint-disable-next-line @next/next/no-img-element -- a static SVG served with immutable caching */}
                  <img src={c.thumbnailPath} alt="" width={480} height={270} loading="lazy" decoding="async" />
                </span>
                <span className="lx-explore-name">
                  {c.owner}/<strong>{c.name}</strong>
                </span>
              </Link>
              {c.description && <p className="lx-explore-desc">{c.description}</p>}
              <dl className="lx-explore-stats">
                {c.stars !== null && (
                  <div>
                    <dt className="sr-only">Stars</dt>
                    <dd>
                      <StarGlyph size={13} /> {compact.format(c.stars).toLowerCase()}
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Files</dt>
                  <dd>{n(c.files)}</dd>
                </div>
                <div>
                  <dt>Cycles</dt>
                  <dd>{n(c.cycles)}</dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
      ) : (
        <p className="lx-explore-empty">
          No featured map matches. Press <kbd>Enter</kbd> to map it anyway if it&rsquo;s a GitHub repository.
        </p>
      )}
    </>
  );
}
