import type { GraphSource, GraphSummary, Limits } from "@repomind/core";

/** Parent ↔ analyzer child messages over IPC (05 §7.2). The graph goes to disk, never over IPC. */

export interface StartMessage {
  type: "start";
  root: string;
  graphPath: string;
  limits: Partial<Limits>;
  source: Omit<GraphSource, "analyzedAt" | "kind">;
}

export type ChildMessage =
  | { type: "progress"; step: "discovering" | "parsing" | "resolving" | "building"; done: number; total: number }
  | { type: "result"; graphPath: string; summary: GraphSummary }
  | { type: "error"; code: "ANALYSIS_TIMEOUT" | "ANALYSIS_FAILED" | "LANGUAGE_UNSUPPORTED" | "REPO_EMPTY"; message: string };
