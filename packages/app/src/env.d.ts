import type { RepoGraph } from "@repomind/core/graph";

declare module "elkjs/lib/elk-worker.min.js";

declare global {
  interface Window {
    /** A graph inlined into the page (an exported standalone map). */
    __REPOMIND_GRAPH__?: RepoGraph;
  }
}
