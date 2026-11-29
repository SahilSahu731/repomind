import "server-only";

/** Artifact key for a snapshot's graph (05 §8.1): immutable, keyed by repo, commit, and engine compat. */
export function graphArtifactKey(input: { repoId: string; commitSha: string; compat: number }): string {
  if (!/^[0-9a-f]{40}$/.test(input.commitSha))
    throw new Error("commitSha must be 40 lowercase hex characters");
  if (!Number.isInteger(input.compat) || input.compat < 1)
    throw new Error("compat must be a positive integer");
  return `graphs/${input.repoId}/${input.commitSha}/c${input.compat}.json`;
}
