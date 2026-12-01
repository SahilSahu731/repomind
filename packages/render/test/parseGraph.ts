import type { RepoGraph } from "@repomind/core";

export const parseGraph = (json: string): RepoGraph => JSON.parse(json) as RepoGraph;
