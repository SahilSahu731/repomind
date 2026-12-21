/**
 * Fuzzy path search for the command palette (RM-0609): subsequence matching with bonuses for
 * matches at path-segment starts, consecutive runs, and in the file name. Allocation-free inner loop.
 */

export interface SearchHit {
  index: number;
  score: number;
}

const SEP = 47; // "/"
const DOT = 46;
const DASH = 45;
const UNDER = 95;

function lower(c: number): number {
  return c >= 65 && c <= 90 ? c + 32 : c;
}

/** Score `path` against a lowercased query, or -1 when the query is not a subsequence. */
export function scorePath(path: string, q: string): number {
  const n = path.length;
  const m = q.length;
  if (m === 0) return 0;
  if (m > n) return -1;
  const base = path.lastIndexOf("/") + 1;
  let qi = 0;
  let score = 0;
  let run = 0;
  let first = -1;
  for (let i = 0; i < n && qi < m; i++) {
    const c = lower(path.charCodeAt(i));
    if (c !== q.charCodeAt(qi)) {
      run = 0;
      continue;
    }
    if (first < 0) first = i;
    const prev = i === 0 ? SEP : path.charCodeAt(i - 1);
    let s = 1;
    if (prev === SEP) s += 8;
    else if (prev === DOT || prev === DASH || prev === UNDER) s += 4;
    if (i >= base) s += 2;
    run++;
    if (run > 1) s += 3 * (run - 1);
    score += s;
    qi++;
  }
  if (qi < m) return -1;
  // Shorter paths and earlier first matches rank higher.
  return score * 10 - Math.min(n, 200) / 4 - (first >= base ? 0 : 2);
}

/** Top `limit` paths for `query`, best first; ties keep input order. */
export function searchPaths(paths: readonly string[], query: string, limit = 50): SearchHit[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, "");
  if (!q) return [];
  const hits: SearchHit[] = [];
  let min = -Infinity;
  for (let i = 0; i < paths.length; i++) {
    const score = scorePath(paths[i]!, q);
    if (score < 0 || (hits.length >= limit && score <= min)) continue;
    hits.push({ index: i, score });
    if (hits.length > limit * 2) {
      hits.sort((a, b) => b.score - a.score || a.index - b.index);
      hits.length = limit;
      min = hits[limit - 1]!.score;
    }
  }
  hits.sort((a, b) => b.score - a.score || a.index - b.index);
  if (hits.length > limit) hits.length = limit;
  return hits;
}
