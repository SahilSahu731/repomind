/** The live server's API (packages/live/src/server.ts), same origin, with the per-run token. */
import type { GraphDiff, HealthFlag, RepoGraph } from "@repomind/core/graph";

export interface Session {
  id: string;
  label: string;
  agent: string;
  startedAt: string;
  endedAt: string | null;
  baseHash: string;
}

export interface ServerStatus {
  /** The repository's absolute path on this machine. */
  root: string;
  /** URL scheme of the editor for "Open file". */
  editor: string;
}

export interface UpdateRecord {
  seq: number;
  at: string;
  hash: string;
  scope: "edits" | "files" | "full";
  ms: number;
  sessions: string[];
  diff: GraphDiff;
}

export class LiveClient {
  readonly #token: string;
  readonly #snapshots = new Map<string, Promise<RepoGraph>>();

  constructor(token: string) {
    this.#token = token;
  }

  async #get<T>(path: string): Promise<T> {
    const res = await fetch(path, { headers: { authorization: `Bearer ${this.#token}` }, cache: "no-store" });
    if (res.status === 401) throw new Error("The access token is wrong or expired. Open the link `repomind live` printed.");
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    return (await res.json()) as T;
  }

  graph(): Promise<RepoGraph> {
    return this.#get("/api/graph");
  }

  status(): Promise<ServerStatus> {
    return this.#get("/api/status");
  }

  /** Where the viewer reads a file's source (same origin; a fetch URL, so it carries the token). */
  sourceUrl(path: string): string {
    return `/api/source?path=${encodeURIComponent(path)}&token=${encodeURIComponent(this.#token)}`;
  }

  sessions(): Promise<Session[]> {
    return this.#get("/api/sessions");
  }

  updates(session: string): Promise<UpdateRecord[]> {
    return this.#get(`/api/updates?session=${encodeURIComponent(session)}&limit=1000`);
  }

  async flags(session: string): Promise<HealthFlag[]> {
    return (await this.#get<{ current: HealthFlag[] }>(`/api/flags?session=${encodeURIComponent(session)}`)).current;
  }

  /** A stored graph by hash; cached (snapshots never change). */
  snapshot(hash: string): Promise<RepoGraph> {
    let p = this.#snapshots.get(hash);
    if (!p) {
      p = this.#get<RepoGraph>(`/api/snapshots/${hash}`);
      p.catch(() => this.#snapshots.delete(hash));
      this.#snapshots.set(hash, p);
    }
    return p;
  }

  /** Server-sent events: updates and flags as they happen. Returns a function that stops them. */
  events(handlers: { update(u: UpdateRecord): void; flag(): void; status(connected: boolean): void }): () => void {
    const source = new EventSource(`/api/events?token=${encodeURIComponent(this.#token)}`);
    source.addEventListener("update", (e) => handlers.update(JSON.parse((e as MessageEvent<string>).data) as UpdateRecord));
    source.addEventListener("flag", () => handlers.flag());
    source.addEventListener("ready", () => handlers.status(true));
    source.addEventListener("error", () => handlers.status(false));
    return () => source.close();
  }
}
