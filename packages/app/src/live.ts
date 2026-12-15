/** Pure helpers for the live map (RM-1811): no DOM, no network. */
import type { GraphDiff, HealthFlag } from "@repomind/core/graph";

/** How long a touched file glows (matches the viewer's 90 s fade). */
export const GLOW_MS = 90_000;

/** Files an update touched: added, removed, changed, or whose imports changed. */
export function touchedPaths(diff: GraphDiff): string[] {
  const out = new Set<string>();
  for (const f of diff.files.added) out.add(f.path);
  for (const f of diff.files.removed) out.add(f.path);
  for (const f of diff.files.changed) out.add(f.path);
  for (const e of [...diff.edges.added, ...diff.edges.removed, ...diff.edges.changed]) out.add(e.from);
  for (const e of [...diff.packageEdges.added, ...diff.packageEdges.removed]) out.add(e.from);
  return [...out].sort();
}

/** Records new touches at `now` and forgets ones that finished glowing. */
export function touch(prev: ReadonlyMap<string, number>, paths: readonly string[], now: number): Map<string, number> {
  const next = new Map<string, number>();
  for (const [p, at] of prev) if (now - at < GLOW_MS) next.set(p, at);
  for (const p of paths) next.set(p, now);
  return next;
}

/** Flags by every file they involve, deduplicated by id. */
export function flagsByPath(flags: readonly HealthFlag[]): Map<string, HealthFlag[]> {
  const out = new Map<string, HealthFlag[]>();
  const seen = new Set<string>();
  for (const f of flags) {
    if (seen.has(f.id)) continue;
    seen.add(f.id);
    for (const p of new Set(f.files)) {
      const list = out.get(p);
      if (list) list.push(f);
      else out.set(p, [f]);
    }
  }
  return out;
}

/**
 * Reads the access token from `?token=` (the link `repomind live` prints), keeps it for this tab,
 * and returns the URL without it so it doesn't stay in the address bar or history.
 */
export function takeToken(href: string, storage: Pick<Storage, "getItem" | "setItem">): { token: string | null; clean: string | null } {
  const url = new URL(href);
  const given = url.searchParams.get("token");
  if (given) {
    storage.setItem("repomind-live-token", given);
    url.searchParams.delete("token");
    return { token: given, clean: url.toString() };
  }
  return { token: storage.getItem("repomind-live-token"), clean: null };
}

/**
 * A link that opens a file in the user's editor (`vscode://file/…`; Cursor, Windsurf and Zed use the
 * same form). `root` is the repository's absolute path on this machine.
 */
export function editorUrl(scheme: string, root: string, file: string): string {
  const abs = `${root.replaceAll("\\", "/").replace(/\/$/, "")}/${file}`.replace(/^\//, "");
  return `${scheme}://file/${abs.split("/").map(encodeURIComponent).join("/").replace(/^([A-Za-z])%3A/, "$1:")}`;
}
