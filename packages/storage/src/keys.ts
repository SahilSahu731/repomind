/** Artifact keys (05 §8.1): `g/{compat}/{githubRepoId | r{repositoryUuid}}/{commitSha}.json`. Immutable. */

export interface GraphKeyInput {
  compat: number;
  /** GitHub's numeric id; stable across renames and transfers. */
  githubRepoId?: number | null;
  /** Our repository uuid, used when the GitHub id isn't known yet. */
  repositoryId: string;
  commitSha: string;
}

const SHA = /^[0-9a-f]{40}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function graphArtifactKey(input: GraphKeyInput): string {
  if (!SHA.test(input.commitSha)) throw new Error("commitSha must be 40 lowercase hex characters");
  if (!Number.isInteger(input.compat) || input.compat < 1) throw new Error("compat must be a positive integer");
  let owner: string;
  if (input.githubRepoId != null) {
    if (!Number.isSafeInteger(input.githubRepoId) || input.githubRepoId < 1)
      throw new Error("githubRepoId must be a positive integer");
    owner = String(input.githubRepoId);
  } else {
    if (!UUID.test(input.repositoryId)) throw new Error("repositoryId must be a lowercase uuid");
    owner = `r${input.repositoryId}`;
  }
  return `g/${input.compat}/${owner}/${input.commitSha}.json`;
}

const KEY = /^g\/[1-9]\d*\/(?:[1-9]\d*|r[0-9a-f-]{36})\/[0-9a-f]{40}\.json$/;

/** Guards every store call: only keys this module produces are accepted. */
export function assertGraphKey(key: string): void {
  if (!KEY.test(key)) throw new Error(`Not a graph artifact key: ${JSON.stringify(key)}`);
}
