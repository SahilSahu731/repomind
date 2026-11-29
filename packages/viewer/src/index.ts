/** Viewer URL-state params (05 §10.4). The React map itself is built in S06. */
export const VIEWER_PARAMS = ["focus", "depth", "expand", "sel", "path", "hide", "view", "dir"] as const;
export type ViewerParam = (typeof VIEWER_PARAMS)[number];

/** Keeps only the params the viewer understands; unknown params are ignored (05 §10.4). */
export function pickViewerParams(search: URLSearchParams): Partial<Record<ViewerParam, string>> {
  const out: Partial<Record<ViewerParam, string>> = {};
  for (const key of VIEWER_PARAMS) {
    const value = search.get(key);
    if (value !== null) out[key] = value;
  }
  return out;
}
