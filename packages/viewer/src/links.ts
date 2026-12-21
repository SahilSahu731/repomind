/** Outbound links the viewer builds (GitHub source, raw source, wrong-edge issues). Pure. */

const enc = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

export interface RepoRef {
  owner: string;
  repo: string;
  sha: string;
}

export const githubBlobUrl = (r: RepoRef, path: string): string =>
  `https://github.com/${r.owner}/${r.repo}/blob/${r.sha}/${enc(path)}`;

export const rawSourceUrl = (r: RepoRef, path: string): string =>
  `https://raw.githubusercontent.com/${r.owner}/${r.repo}/${r.sha}/${enc(path)}`;

/** Where wrong-edge reports go (08 §11). */
export const ISSUE_REPO = "SahilSahu731/repomind";

export interface WrongEdgeReport extends RepoRef {
  /** The importing file. */
  file: string;
  /** The imported file, when reporting one edge. */
  target?: string;
}

/**
 * A pre-filled GitHub issue for the "wrong edge" form (RM-0616). Field names match the ids in
 * `.github/ISSUE_TEMPLATE/wrong-edge.yml`; the reporter fills in what's actually wrong.
 */
export function wrongEdgeIssueUrl(r: WrongEdgeReport): string {
  const q = new URLSearchParams({
    template: "wrong-edge.yml",
    title: `Wrong edge: ${r.file}${r.target ? ` → ${r.target}` : ""}`,
    labels: "accuracy",
    repo: `${r.owner}/${r.repo}@${r.sha}`,
    from: r.file,
    specifier: "",
    expected: "",
    actual: r.target ? `an edge to ${r.target}` : "",
  });
  return `https://github.com/${ISSUE_REPO}/issues/new?${q.toString()}`;
}
