/** Recently viewed maps, kept in this browser only (RM-0704). Never stores private repos. */

const KEY = "rm-recent-maps";
const MAX = 12;

export interface RecentMap {
  owner: string;
  repo: string;
  at: number;
}

export function readRecentMaps(storage: Pick<Storage, "getItem"> = localStorage): RecentMap[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (m): m is RecentMap => typeof m?.owner === "string" && typeof m?.repo === "string" && typeof m?.at === "number",
    );
  } catch {
    return [];
  }
}

export function recordRecentMap(owner: string, repo: string, storage: Pick<Storage, "getItem" | "setItem"> = localStorage, now = Date.now()): void {
  try {
    const key = `${owner}/${repo}`.toLowerCase();
    const rest = readRecentMaps(storage).filter((m) => `${m.owner}/${m.repo}`.toLowerCase() !== key);
    storage.setItem(KEY, JSON.stringify([{ owner, repo, at: now }, ...rest].slice(0, MAX)));
  } catch {
    // Storage full or disabled: nothing to remember.
  }
}
