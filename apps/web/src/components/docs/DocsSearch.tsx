"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";

export interface SearchEntry {
  slug: string;
  title: string;
  headings: Array<{ id: string; text: string }>;
}

interface Hit {
  href: string;
  label: string;
  page: string;
}

/** Matches when every word of the query starts a word in the text (case-insensitive). */
export function matches(text: string, query: string): boolean {
  const words = text.toLowerCase().split(/[^a-z0-9.]+/).filter(Boolean);
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((q) => words.some((w) => w.startsWith(q)) || text.toLowerCase().includes(q));
}

export function searchDocs(index: SearchEntry[], query: string, limit = 8): Hit[] {
  if (!query.trim()) return [];
  const hits: Hit[] = [];
  for (const e of index) {
    if (matches(e.title, query)) hits.push({ href: `/-/docs/${e.slug}`, label: e.title, page: e.title });
  }
  for (const e of index) {
    for (const h of e.headings) {
      if (matches(h.text, query)) hits.push({ href: `/-/docs/${e.slug}#${h.id}`, label: h.text, page: e.title });
    }
  }
  return hits.slice(0, limit);
}

/** Client-side search over doc titles and headings (RM-0804). */
export function DocsSearch({ index }: { index: SearchEntry[] }) {
  const [query, setQuery] = useState("");
  const id = useId();
  const hits = useMemo(() => searchDocs(index, query), [index, query]);
  return (
    <div className="lx-docs-search" role="search">
      <label htmlFor={id} className="sr-only">
        Search the docs
      </label>
      <input
        id={id}
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && setQuery("")}
        placeholder="Search the docs"
        autoComplete="off"
        spellCheck={false}
        aria-describedby={`${id}-status`}
      />
      <p id={`${id}-status`} className="sr-only" aria-live="polite">
        {query.trim() ? `${hits.length} ${hits.length === 1 ? "result" : "results"}` : ""}
      </p>
      {query.trim() && (
        <ul className="lx-docs-hits">
          {hits.length === 0 ? (
            <li className="lx-docs-nohit">No matches. Try another word.</li>
          ) : (
            hits.map((h) => (
              <li key={h.href}>
                <Link href={h.href} onClick={() => setQuery("")}>
                  <span>{h.label}</span>
                  {h.label !== h.page && <small>{h.page}</small>}
                </Link>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
