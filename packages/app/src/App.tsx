import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { diffGraphs, fixPrompt, type HealthFlag, type RepoGraph } from "@repomind/core/graph";
import { toLayoutDiff, type LayoutDiff } from "@repomind/layout";
import { Viewer, type HostAdapter, type LiveOverlay } from "@repomind/viewer";
import type { LiveClient, ServerStatus, Session, UpdateRecord } from "./api";
import { editorUrl, flagsByPath, GLOW_MS, touch, touchedPaths } from "./live";

const elkWorker = () => new Worker(new URL("./elk.worker.ts", import.meta.url), { type: "module" });

function Toast({ message }: { message: string | null }) {
  return (
    <div className="app-toast" role="status" aria-live="polite">
      {message}
    </div>
  );
}

function useToast(): [string | null, (m: string) => void] {
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const show = useCallback((m: string) => {
    setMessage(m);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(null), 3500);
  }, []);
  return [message, show];
}

/** Shows text to copy by hand when the browser blocks the clipboard. */
function CopyBox({ text, onClose }: { text: string; onClose: () => void }) {
  return (
    <div className="app-copy" role="dialog" aria-modal="true" aria-label="Fix instruction">
      <p>Copy this and paste it to your agent:</p>
      <textarea readOnly value={text} rows={8} autoFocus onFocus={(e) => e.currentTarget.select()} />
      <button type="button" onClick={onClose}>
        Close
      </button>
    </div>
  );
}

/** A graph from graph.json or inlined into the page (RM-1303). */
export function StaticApp({ graph }: { graph: RepoGraph }) {
  const [toast, notify] = useToast();
  const host: HostAdapter = useMemo(() => ({ elkWorker, notify }), [notify]);
  return (
    <div className="app">
      <header className="app-bar">
        <strong>RepoMind</strong>
        <span className="app-muted">{graph.summary.files.toLocaleString()} files</span>
      </header>
      <main className="app-main">
        <Viewer graph={graph} host={host} />
      </main>
      <Toast message={toast} />
    </div>
  );
}

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** The live map (RM-1811): the current graph as the agent edits, with a session timeline. */
export function LiveApp({ client }: { client: LiveClient }) {
  const [head, setHead] = useState<RepoGraph | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [touched, setTouched] = useState<{ map: Map<string, number>; now: number }>({ map: new Map(), now: 0 });
  const [sessions, setSessions] = useState<Session[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [updates, setUpdates] = useState<UpdateRecord[]>([]);
  const [flags, setFlags] = useState<HealthFlag[]>([]);
  /** Bumped when flags may have changed (raised, or fixed by an update). */
  const [flagTick, setFlagTick] = useState(0);
  /** Timeline position: null follows the live graph; 0 is the session's start, i is update i. */
  const [point, setPoint] = useState<number | null>(null);
  /** The other end of a comparison. */
  const [pinned, setPinned] = useState<number | null>(null);
  const [shown, setShown] = useState<RepoGraph | null>(null);
  const [compare, setCompare] = useState<LayoutDiff | null>(null);
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [toast, notify] = useToast();
  const [copyText, setCopyText] = useState<string | null>(null);

  const session = sessions.find((s) => s.id === sessionId) ?? null;
  const openSessions = useMemo(() => sessions.filter((s) => s.endedAt === null), [sessions]);

  // Coalesce graph fetches: at most one in flight, one queued.
  const fetching = useRef<{ busy: boolean; again: boolean }>({ busy: false, again: false });
  const refreshGraph = useCallback(async () => {
    const f = fetching.current;
    if (f.busy) {
      f.again = true;
      return;
    }
    f.busy = true;
    try {
      do {
        f.again = false;
        setHead(await client.graph());
        setError(null);
      } while (f.again);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      f.busy = false;
    }
  }, [client]);

  const refreshSessions = useCallback(async () => {
    const list = await client.sessions();
    setSessions(list);
    setSessionId((cur) => (cur && list.some((s) => s.id === cur) ? cur : (list[0]?.id ?? null)));
  }, [client]);

  useEffect(() => {
    let live = true;
    Promise.all([client.graph(), client.sessions()])
      .then(([graph, list]) => {
        if (!live) return;
        setHead(graph);
        setSessions(list);
        setSessionId((cur) => cur ?? list[0]?.id ?? null);
      })
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [client]);

  useEffect(() => {
    let live = true;
    Promise.all(openSessions.map((s) => client.flags(s.id).catch(() => [] as HealthFlag[])))
      .then((all) => live && setFlags(all.flat()))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [client, openSessions, flagTick]);

  useEffect(() => {
    let live = true;
    // Without it the map still works; only "Open file" is missing.
    client
      .status()
      .then((s) => live && setStatus(s))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [client]);

  const sessionRef = useRef(sessionId);
  useEffect(() => {
    sessionRef.current = sessionId;
  }, [sessionId]);

  useEffect(
    () =>
      client.events({
        update: (u) => {
          const now = Date.now();
          setTouched((t) => ({ map: touch(t.map, touchedPaths(u.diff), now), now }));
          void refreshGraph();
          if (sessionRef.current && u.sessions.includes(sessionRef.current)) setUpdates((list) => [...list, u]);
          void refreshSessions().catch(() => undefined);
          setFlagTick((n) => n + 1);
        },
        flag: () => setFlagTick((n) => n + 1),
        status: setConnected,
      }),
    [client, refreshGraph, refreshSessions],
  );

  useEffect(() => {
    if (!sessionId) return;
    let live = true;
    client
      .updates(sessionId)
      .then((u) => {
        if (!live) return;
        setUpdates(u);
        // Recent changes keep glowing across a reload.
        const now = Date.now();
        const recent = u.filter((x) => now - Date.parse(x.at) < GLOW_MS);
        setTouched((t) => {
          const map = new Map(t.map);
          for (const x of recent) for (const p of touchedPaths(x.diff)) map.set(p, Math.max(map.get(p) ?? 0, Date.parse(x.at)));
          return { map, now };
        });
      })
      .catch(() => live && setUpdates([]));
    return () => {
      live = false;
    };
  }, [client, sessionId]);

  // Timeline hashes: the session's base, then each update.
  const hashes = useMemo(() => (session ? [session.baseHash, ...updates.map((u) => u.hash)] : []), [session, updates]);

  useEffect(() => {
    let live = true;
    const load = async () => {
      const b = point === null ? head : await client.snapshot(hashes[point]!);
      const a = pinned === null ? null : await client.snapshot(hashes[pinned]!);
      if (!live) return;
      setShown(b);
      setCompare(a && b ? toLayoutDiff(diffGraphs(a, b)) : null);
    };
    load().catch(() => {
      if (live) notify("That snapshot is no longer stored (only the newest are kept).");
    });
    return () => {
      live = false;
    };
  }, [client, head, hashes, point, pinned, notify]);

  const byPath = useMemo(() => flagsByPath(flags), [flags]);
  const overlay: LiveOverlay | undefined = useMemo(
    () =>
      point === null && pinned === null
        ? {
            touched: touched.map,
            now: touched.now,
            flags: new Map([...byPath].map(([p, list]) => [p, list.map((f) => f.message)])),
            onFix: (p: string) => {
              const text = fixPrompt(byPath.get(p) ?? []);
              navigator.clipboard.writeText(text).then(
                () => notify("Copied. Paste it to your agent."),
                () => setCopyText(text),
              );
            },
          }
        : // Timeline: keep positions stable, but no glows or flags (they describe now).
          { touched: new Map(), now: 0, flags: new Map() },
    [point, pinned, touched, byPath, notify],
  );
  const host: HostAdapter = useMemo(
    () => ({
      elkWorker,
      notify,
      getSourceUrl: (p) => client.sourceUrl(p),
      ...(status
        ? {
            openFile: (p: string) => {
              window.location.href = editorUrl(status.editor, status.root, p);
            },
          }
        : {}),
    }),
    [notify, client, status],
  );

  if (error && !head) {
    return (
      <div className="app app-center">
        <p role="alert">{error}</p>
      </div>
    );
  }
  const last = hashes.length - 1;
  return (
    <div className="app">
      <header className="app-bar">
        <strong>RepoMind live</strong>
        <span className={`app-dot${connected ? " app-on" : ""}`} aria-hidden="true" />
        <span className="app-muted">{connected ? "watching" : "reconnecting…"}</span>
        {head && <span className="app-muted">{head.summary.files.toLocaleString()} files</span>}
        {flags.length > 0 && (
          <span className="app-flags">
            {flags.length} {flags.length === 1 ? "flag" : "flags"}
          </span>
        )}
        <span className="app-grow" />
        {sessions.length > 0 && (
          <label className="app-field">
            <span>Session</span>
            <select
              value={sessionId ?? ""}
              onChange={(e) => {
                setSessionId(e.target.value);
                setPoint(null);
                setPinned(null);
              }}
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.agent} · {s.label || "session"} · {time(s.startedAt)}
                  {s.endedAt ? "" : " (open)"}
                </option>
              ))}
            </select>
          </label>
        )}
      </header>
      {session && (
        <div className="app-timeline" role="group" aria-label="Session timeline">
          <input
            type="range"
            min={0}
            max={Math.max(0, last)}
            value={point ?? last}
            onChange={(e) => {
              const v = Number(e.target.value);
              setPoint(v === last && pinned === null ? null : v);
            }}
            aria-label="Scrub the session"
            aria-valuetext={point === null ? "live" : point === 0 ? "session start" : `update ${point} of ${last}`}
            disabled={last < 1}
          />
          <span className="app-muted app-pos">
            {point === null ? "Live" : point === 0 ? `Start · ${time(session.startedAt)}` : `${point}/${last} · ${time(updates[point - 1]!.at)}`}
          </span>
          {pinned === null ? (
            <button type="button" onClick={() => setPinned(point ?? last)} disabled={last < 1} title="Compare this point with another">
              Compare from here
            </button>
          ) : (
            <>
              <span className="app-cmp">
                Comparing {pinned === 0 ? "start" : `#${pinned}`} → {point === null ? "live" : point === 0 ? "start" : `#${point}`}
              </span>
              <button type="button" onClick={() => setPinned(null)}>
                Stop comparing
              </button>
            </>
          )}
          {point !== null && (
            <button type="button" onClick={() => setPoint(null)}>
              Back to live
            </button>
          )}
          {last < 1 && <span className="app-muted">Changes during the session show up here.</span>}
        </div>
      )}
      <main className="app-main">
        {shown ? <Viewer graph={shown} host={host} live={overlay} compare={compare} /> : <p className="app-center app-muted">Loading the graph…</p>}
      </main>
      {copyText !== null && <CopyBox text={copyText} onClose={() => setCopyText(null)} />}
      <Toast message={toast} />
    </div>
  );
}
