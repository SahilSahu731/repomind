/**
 * What the viewer needs from wherever it runs (web, CLI, VS Code). Everything is optional:
 * a missing capability hides the matching button.
 */
export interface HostAdapter {
  /** Open a file in an editor (CLI and VS Code). */
  openFile?(path: string): void;
  /** Where to fetch a file's source for peek, or null when it must not be fetched (private repos). */
  getSourceUrl?(path: string): string | null;
  /** Analytics events (05 §18). The host decides what may be sent. */
  analytics?(event: string, props: Record<string, unknown>): void;
  /**
   * Creates the ELK Web Worker, e.g. `() => new Worker(new URL("./elk.worker.ts", import.meta.url))`.
   * The bundled main-thread ELK is used when absent.
   */
  elkWorker?: () => unknown;
  /** Short notices ("That file isn't in this commit"). */
  notify?(message: string): void;
  /** Written under exported pictures, e.g. the site's domain. Default "RepoMind". */
  siteName?: string;
  /** Links for the share menu. */
  shareLinks?(search: string): { link: string; permalink: string };
  /** Opens the page that makes README embeds. Absent: no such menu item. */
  openEmbedBuilder?(): void;
}
