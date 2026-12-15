/**
 * Live host (RM-1807): one per repository. Watches the folder, keeps the live graph current,
 * records every structural change, and tells subscribers (HTTP/SSE, MCP, CLI) in order.
 */
import { EventEmitter } from "node:events";
import path from "node:path";
import {
  createLiveGraph,
  diffGraphs,
  findDuplicates,
  fingerprintable,
  FunctionIndex,
  functionKey,
  type DuplicateGroup,
  type FunctionPrint,
  fixPrompt,
  healthFlags,
  isEmptyGraphDiff,
  repoAreas,
  type HealthFlag,
  overview,
  type GraphDiff,
  type LiveGraph,
  type LiveGraphOptions,
  type LiveUpdate,
  type Overview,
  type RepoAreas,
  type RepoGraph,
} from "@repomind/core";
import { graphHash, SessionStore, type Flag, type Session, type UpdateRecord } from "./store";
import { watchFolder, type Watcher } from "./watcher";

/** Session snapshots kept for the live map's timeline (newest updates). */
export const SNAPSHOTS_KEPT = 200;

export interface LiveHostOptions {
  root: string;
  /** Watch the folder. Default true; tests and one-shot tools can call `update()` themselves. */
  watch?: boolean;
  debounceMs?: number;
  /** Keep sessions and updates in `.repomind/live.db`. Default true. */
  persist?: boolean;
  now?: () => Date;
  analysis?: Omit<LiveGraphOptions, "root">;
  /**
   * Without hooks, infer sessions from activity: a structural change with no session open starts
   * one (from the graph before the change), and this long without changes ends it. Off by default;
   * `repomind live` uses 5 minutes.
   */
  inferSessionsIdleMs?: number;
  /**
   * Fingerprint functions to flag near-duplicates a session adds (RM-1805). Default true. The
   * index fills in the background after start; `functionsReady()` resolves when it has.
   */
  duplicates?: boolean;
}

/** What an agent hook reports (RM-1809). */
export interface HookInput {
  event: "session-start" | "post-edit" | "stop" | "session-end";
  /** "claude-code", "cursor", … */
  agent: string;
  /** The agent's own session id; hooks without one share a single session per agent. */
  externalId?: string;
  /** Files the agent just edited (post-edit). */
  paths?: string[];
  /** Claude Code's stop_hook_active: the agent is already continuing because of a stop hook. */
  stopActive?: boolean;
}

export interface HookResult {
  session: Session | null;
  /** Text for the agent, or null when there is nothing to say. */
  message: string | null;
  /** Stop: the agent should keep working (fix the problems) instead of finishing. */
  block: boolean;
  /** Flags in the message. */
  flags: HealthFlag[];
}

/** Agent name for sessions the host infers from activity. */
export const INFERRED_AGENT = "inferred";

export interface HostEvents {
  /** A structural change, in order (`seq` increases by store order). */
  update: [UpdateRecord];
  session: [Session];
  /** A health flag raised for the first time in a session, after the update that caused it. */
  flag: [Flag];
  /** The watcher failed; the graph was rebuilt from scratch. */
  error: [Error];
}

export class LiveHost extends EventEmitter<HostEvents> {
  readonly root: string;
  readonly store: SessionStore;
  #live: LiveGraph;
  #watcher: Watcher | undefined;
  #hash: string;
  #seq = 0;
  #pending: Promise<unknown> = Promise.resolve();
  #closed = false;
  /** Per open session: its baseline graph and areas (parsed once). */
  readonly #bases = new Map<string, { graph: RepoGraph; areas: RepoAreas }>();
  /** Per session: flags for the graph with this hash. */
  readonly #flagCache = new Map<string, { hash: string; flags: HealthFlag[] }>();
  #inferIdleMs = 0;
  #idleTimer: NodeJS.Timeout | undefined;
  /** Function fingerprints (RM-1805); null when duplicate detection is off. */
  #functions: FunctionIndex | null = null;
  #functionsIndexed = false;
  #functionsReady: Promise<void> = Promise.resolve();
  #groups: { version: number; groups: DuplicateGroup[] } | null = null;
  /** Per session: the functions that existed when it started (`functionKey`s). */
  readonly #baseFunctions = new Map<string, ReadonlySet<string>>();

  private constructor(root: string, live: LiveGraph, store: SessionStore) {
    super();
    this.root = root;
    this.#live = live;
    this.store = store;
    this.#hash = graphHash(live.graph);
  }

  static async start(options: LiveHostOptions): Promise<LiveHost> {
    const root = path.resolve(options.root);
    const store = SessionStore.open(options.persist === false ? ":memory:" : root, {
      ...(options.now ? { now: options.now } : {}),
    });
    try {
      const live = await createLiveGraph({
        ...options.analysis,
        root,
        ...(options.now ? { now: options.now } : {}),
      });
      const host = new LiveHost(root, live, store);
      host.#seq = store.latestSeq();
      host.#inferIdleMs = options.inferSessionsIdleMs ?? 0;
      if (options.duplicates !== false) {
        const index = new FunctionIndex(root);
        host.#functions = index;
        host.#functionsReady = index.sync(live.graph).then(
          () => {
            host.#functionsIndexed = true;
            // Sessions that started while indexing begin from what the index found.
            for (const s of store.sessions({ openOnly: true }))
              if (!host.#baseFunctions.has(s.id)) host.#baseFunctions.set(s.id, host.#functionKeys());
          },
          (e: unknown) => host.#fail(e),
        );
      }
      if (options.watch !== false) {
        host.#watcher = await watchFolder(root, {
          ...(options.debounceMs !== undefined ? { debounceMs: options.debounceMs } : {}),
          onBatch: (paths) => void host.update(paths).catch((e: unknown) => host.#fail(e)),
          onError: (error) => host.#fail(error),
        });
      }
      return host;
    } catch (error) {
      store.close();
      throw error;
    }
  }

  get graph(): RepoGraph {
    return this.#live.graph;
  }

  get hash(): string {
    return this.#hash;
  }

  /** Sequence number of the last recorded update (0 when none). */
  get seq(): number {
    return this.#seq;
  }

  /** Applies changed paths now (the watcher calls this; hooks and tests may too). */
  update(paths: Iterable<string>): Promise<UpdateRecord | null> {
    const list = [...paths];
    return this.#enqueue(() => this.#live.update(list), list);
  }

  /** Function fingerprints by file (empty until the index is filled, or when detection is off). */
  functionIndex(): ReadonlyMap<string, FunctionPrint[]> {
    return this.#functionsIndexed && this.#functions ? this.#functions.functions : new Map();
  }

  /** Resolves when the function index has been filled (duplicate detection, RM-1805). */
  functionsReady(): Promise<void> {
    return this.#functionsReady;
  }

  /** Near-duplicate functions in the repository now (empty until the index is filled). */
  duplicates(): DuplicateGroup[] {
    const index = this.#functions;
    if (!index || !this.#functionsIndexed) return [];
    let groups = this.#groups;
    if (groups?.version !== index.version) {
      groups = { version: index.version, groups: findDuplicates(index.functions) };
      this.#groups = groups;
    }
    return groups.groups;
  }

  #functionKeys(): Set<string> {
    const keys = new Set<string>();
    for (const [p, fns] of this.#functions?.functions ?? []) for (const fn of fns) keys.add(functionKey(p, fn));
    return keys;
  }

  /** Re-fingerprints what an update touched: the changed paths (files or folders) that are source files now. */
  #syncFunctions(graph: RepoGraph, paths: readonly string[] | null): void {
    const index = this.#functions;
    if (!index || !this.#functionsIndexed) return; // the background fill reads disk as it is
    const source = fingerprintable(graph);
    const sourceSet = new Set(source);
    index.retain(sourceSet);
    if (paths === null) {
      index.update(source);
      return;
    }
    const touched = new Set<string>();
    for (const p of paths) {
      const rel = path.isAbsolute(p) ? path.relative(this.root, p).split(path.sep).join("/") : p.replace(/^\.\//, "");
      if (rel.startsWith("..")) continue;
      if (sourceSet.has(rel)) touched.add(rel);
      // A folder (added, removed or renamed): everything under it.
      else for (const f of source) if (rel === "" || f.startsWith(`${rel}/`)) touched.add(f);
    }
    index.update(touched);
  }

  /**
   * Makes sure the graph reflects these paths as they are on disk now: waits for queued updates,
   * then updates only if a path changed since (checked by file stamps, no parsing).
   */
  async refresh(paths: string[] = []): Promise<void> {
    await this.idle();
    if (paths.length > 0 && !this.#live.isCurrent(paths)) await this.update(paths);
  }

  /** Re-reads everything. */
  rebuild(): Promise<UpdateRecord | null> {
    return this.#enqueue(() => this.#live.rebuild(), null);
  }

  /** Resolves when every queued update has been applied (pending watcher batches are flushed). */
  async idle(): Promise<void> {
    this.#watcher?.flush();
    let last: Promise<unknown>;
    do {
      last = this.#pending;
      await last.catch(() => undefined);
    } while (last !== this.#pending);
  }

  overview(budgetTokens?: number): Overview {
    return overview(this.graph, {
      title: path.basename(this.root),
      ...(budgetTokens !== undefined ? { budgetTokens } : {}),
    });
  }

  startSession(input: { label?: string; agent?: string; externalId?: string } = {}, from: RepoGraph = this.graph): Session {
    const session = this.store.startSession(from, input);
    if (this.#functionsIndexed) this.#baseFunctions.set(session.id, this.#functionKeys());
    this.emit("session", session);
    return session;
  }

  endSession(id: string): Session | null {
    const session = this.store.endSession(id);
    this.#bases.delete(id);
    this.#flagCache.delete(id);
    this.#baseFunctions.delete(id);
    if (session) this.emit("session", session);
    return session;
  }

  /** Structural change since the session started. */
  sessionDiff(id: string): { session: Session; diff: GraphDiff } | null {
    const session = this.store.session(id);
    if (!session) return null;
    const base = this.store.snapshot(session.baseHash);
    if (!base) return null;
    return { session, diff: diffGraphs(base, this.graph) };
  }

  /**
   * Health flags of the session as the repository is now (flags since fixed are gone), worst
   * first. Null for an unknown session.
   */
  currentFlags(id: string): HealthFlag[] | null {
    const key = `${this.#hash}:${this.#functions?.version ?? 0}`;
    const cached = this.#flagCache.get(id);
    if (cached?.hash === key) return cached.flags;
    const base = this.#base(id);
    if (!base) return null;
    // Sessions from before this run (no recorded baseline functions) get no duplicate flags.
    const baseFunctions = this.#baseFunctions.get(id);
    const flags = healthFlags(base.graph, this.graph, {
      baseAreas: base.areas,
      ...(baseFunctions ? { duplicates: { groups: this.duplicates(), baseFunctions } } : {}),
    });
    this.#flagCache.set(id, { hash: key, flags });
    return flags;
  }

  #base(id: string): { graph: RepoGraph; areas: RepoAreas } | null {
    const known = this.#bases.get(id);
    if (known) return known;
    const session = this.store.session(id);
    const graph = session && this.store.snapshot(session.baseHash);
    if (!graph) return null;
    const base = { graph, areas: repoAreas(graph) };
    if (session.endedAt === null) this.#bases.set(id, base);
    return base;
  }

  /**
   * One agent hook (RM-1809). Opens and closes the agent's session, and after edits and before
   * stopping returns the problems it introduced as a "fix this" instruction, each problem once
   * per session (stop repeats errors and warnings still present, unless the agent is already
   * continuing because of a stop hook).
   */
  async hook(input: HookInput): Promise<HookResult> {
    const agent = input.agent.slice(0, 64) || "agent";
    const key = input.externalId || `${agent}:default`;
    const known = this.store.sessionByExternalId(agent, key);
    const open = known && known.endedAt === null ? known : null;
    const none: HookResult = { session: open, message: null, block: false, flags: [] };

    if (input.event === "session-end") {
      return open ? { ...none, session: this.endSession(open.id) } : none;
    }
    // Hooks may arrive without a start (installed mid-session): open one now.
    const session =
      open ?? this.startSession({ agent, externalId: key, label: input.event === "session-start" ? "" : "opened by a hook" });
    if (input.event === "session-start") return { ...none, session };

    // Agents report absolute paths; the graph keys files by repo-relative path.
    const paths = (input.paths ?? [])
      .map((p) => path.relative(this.root, path.resolve(this.root, p)))
      .filter((rel) => rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel))
      .map((rel) => rel.split(path.sep).join("/"));
    await this.refresh(paths);
    const current = this.currentFlags(session.id) ?? [];
    for (const flag of this.store.raiseFlags(session.id, this.#seq, current)) this.emit("flag", flag);

    if (input.event === "post-edit") {
      // Notes (an unused new file) are normal mid-edit; only errors and warnings interrupt.
      const serious = current.filter((f) => f.severity !== "info");
      const fresh = new Set(this.store.markNotified(session.id, serious.map((f) => f.id)));
      const flags = serious.filter((f) => fresh.has(f.id));
      return { session, flags, block: false, message: flags.length ? fixPrompt(flags, { when: "edit" }) : null };
    }
    // stop
    const flags = current.filter((f) => f.severity !== "info");
    this.store.markNotified(session.id, flags.map((f) => f.id));
    if (flags.length === 0 || input.stopActive) return { ...none, session };
    return { session, flags, block: true, message: fixPrompt(flags, { when: "stop" }) };
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    clearTimeout(this.#idleTimer);
    await this.#watcher?.close();
    await this.#pending.catch(() => undefined);
    this.store.close();
    this.removeAllListeners();
  }

  #enqueue(run: () => Promise<LiveUpdate>, paths: readonly string[] | null): Promise<UpdateRecord | null> {
    const next = this.#pending.then(async () => {
      if (this.#closed) return null;
      const before = this.#live.graph;
      const u = await run();
      return this.#record(u, before, u.scope === "full" ? null : paths);
    });
    this.#pending = next.catch(() => undefined);
    return next;
  }

  #record(u: LiveUpdate, before: RepoGraph, paths: readonly string[] | null): UpdateRecord | null {
    if (!u.diff || isEmptyGraphDiff(u.diff)) {
      this.#syncFunctions(u.graph, paths);
      return null;
    }
    this.#hash = graphHash(u.graph);
    // An inferred session starts from before this change, fingerprints included.
    if (this.#inferIdleMs > 0) this.#inferActivity(before);
    this.#syncFunctions(u.graph, paths);
    const sessions = this.store.sessions({ openOnly: true }).map((s) => s.id);
    // The live map's timeline scrubs session snapshots (RM-1811); keep the newest ones only.
    if (sessions.length > 0) this.store.saveSnapshot(u.graph, this.#hash);
    const record = this.store.recordUpdate({
      hash: this.#hash,
      scope: u.scope,
      ms: u.ms,
      sessions,
      diff: u.diff,
    });
    this.#seq = record.seq;
    if (sessions.length > 0 && record.seq % 50 === 0) this.store.pruneSnapshots(SNAPSHOTS_KEPT);
    this.emit("update", record);
    for (const id of sessions) {
      const flags = this.currentFlags(id);
      if (!flags) continue;
      for (const flag of this.store.raiseFlags(id, record.seq, flags)) this.emit("flag", flag);
    }
    return record;
  }

  /** Starts an inferred session if none is open, and (re)arms the idle timer that ends it. */
  #inferActivity(before: RepoGraph): void {
    if (this.store.sessions({ openOnly: true, limit: 1 }).length === 0)
      this.startSession({ agent: INFERRED_AGENT, label: "inferred from file changes" }, before);
    clearTimeout(this.#idleTimer);
    this.#idleTimer = setTimeout(() => {
      if (this.#closed) return;
      for (const s of this.store.sessions({ openOnly: true }))
        if (s.agent === INFERRED_AGENT) this.endSession(s.id);
    }, this.#inferIdleMs);
    this.#idleTimer.unref();
  }

  #fail(error: unknown): void {
    const e = error instanceof Error ? error : new Error(String(error));
    if (this.listenerCount("error") > 0) this.emit("error", e);
    if (!this.#closed) void this.rebuild().catch(() => undefined);
  }
}
