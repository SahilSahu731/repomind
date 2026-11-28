/** Normalize user input to the HTTPS repository URL accepted by the analysis API. */
export function parseGitHubRepository(value: string) {
  let candidate = value.trim();
  if (/^[\w.-]+\/[\w.-]+$/.test(candidate))
    candidate = `https://github.com/${candidate}`;
  else if (/^(?:www\.)?github\.com\//i.test(candidate))
    candidate = `https://${candidate}`;

  try {
    const url = new URL(candidate);
    if (
      url.protocol !== "https:" ||
      !["github.com", "www.github.com"].includes(url.hostname) ||
      url.port ||
      url.username ||
      url.password
    )
      return null;
    const path = url.pathname.replace(/\/+$/, "");
    const match = path.match(/^\/([\w.-]+)\/([\w.-]+)(?:\/tree\/([\w./-]+))?$/);
    if (!match) return null;
    const owner = match[1];
    const repo = match[2].replace(/\.git$/i, "");
    if (
      !owner ||
      !repo ||
      [".", ".."].includes(owner) ||
      [".", ".."].includes(repo)
    )
      return null;
    const branch = match[3] ?? "HEAD";
    return {
      owner,
      repo,
      branch,
      url: `https://github.com/${owner}/${repo}${match[3] ? `/tree/${branch}` : ""}`,
    };
  } catch {
    return null;
  }
}

export function repositoryLoginUrl(repositoryUrl: string) {
  const callbackUrl = `/user/dashboard?${new URLSearchParams({ repoUrl: repositoryUrl })}`;
  return `/login?${new URLSearchParams({ callbackUrl })}`;
}
