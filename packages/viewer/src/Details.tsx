"use client";

import { useEffect, useState } from "react";
import { Badge, Button } from "@repomind/ui";
import { highlight, MAX_PEEK_BYTES, type Token } from "./highlight";
import { githubBlobUrl, wrongEdgeIssueUrl, type RepoRef } from "./links";
import { entryReasons, fileFacts, type GraphModel } from "./model";
import type { HostAdapter } from "./host";

/** Details panel and source peek (RM-0608). Every path is rendered as React text, never as HTML. */

type Peek = { state: "idle" } | { state: "loading" } | { state: "ok"; tokens: Token[] } | { state: "error"; message: string };

function SourcePeek({ url }: { url: string }) {
  const [peek, setPeek] = useState<Peek>({ state: "loading" });
  useEffect(() => {
    const ctrl = new AbortController();
    (async () => {
      try {
        const res = await fetch(url, { signal: ctrl.signal });
        if (res.status === 404) return setPeek({ state: "error", message: "This file isn't on GitHub at this commit." });
        if (!res.ok) return setPeek({ state: "error", message: `GitHub returned ${res.status}.` });
        const len = Number(res.headers.get("content-length") ?? 0);
        if (len > MAX_PEEK_BYTES) return setPeek({ state: "error", message: "This file is too large to preview (over 200 KB)." });
        const text = await res.text();
        if (text.length > MAX_PEEK_BYTES) return setPeek({ state: "error", message: "This file is too large to preview (over 200 KB)." });
        setPeek({ state: "ok", tokens: highlight(text) });
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setPeek({ state: "error", message: "Couldn't load the source. Check your connection." });
      }
    })();
    return () => ctrl.abort();
  }, [url]);

  if (peek.state === "loading" || peek.state === "idle") return <p className="rmv-muted">Loading source…</p>;
  if (peek.state === "error") return <p className="rmv-muted" role="status">{peek.message}</p>;
  return (
    <pre className="rmv-peek" tabIndex={0} aria-label="Source preview">
      <code>
        {peek.tokens.map((t, i) =>
          t.kind === "txt" ? t.text : (
            <span key={i} className={`rmv-${t.kind}`}>
              {t.text}
            </span>
          ),
        )}
      </code>
    </pre>
  );
}

function FileList({ title, files, model, onSelect, typeOnly }: { title: string; files: number[]; model: GraphModel; onSelect: (p: string) => void; typeOnly?: Set<number> }) {
  return (
    <section className="rmv-dsec">
      <h3>
        {title} <span className="rmv-muted">({files.length})</span>
      </h3>
      {files.length === 0 ? (
        <p className="rmv-muted">None</p>
      ) : (
        <ul className="rmv-dlist">
          {files.slice(0, 200).map((f) => (
            <li key={f}>
              <button type="button" className="rmv-link" onClick={() => onSelect(model.paths[f]!)}>
                {model.paths[f]}
              </button>
              {typeOnly?.has(f) && <span className="rmv-muted"> · types</span>}
            </li>
          ))}
          {files.length > 200 && <li className="rmv-muted">and {files.length - 200} more</li>}
        </ul>
      )}
    </section>
  );
}

export function Details({
  model,
  path,
  repo,
  host,
  onSelect,
  onFocus,
  onExpand,
  onPathFrom,
  onClose,
  flags = [],
  onFix,
}: {
  model: GraphModel;
  path: string;
  repo: RepoRef | null;
  host: HostAdapter;
  onSelect: (p: string) => void;
  onFocus: (p: string) => void;
  onExpand: (p: string) => void;
  onPathFrom: (p: string) => void;
  onClose: () => void;
  /** Live map: open health flags on this file (RM-1811). */
  flags?: readonly string[] | undefined;
  /** Live map: copy the fix instruction for them. */
  onFix?: (() => void) | undefined;
}) {
  const [peekOpen, setPeekOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const file = model.fileIndex.get(path);
  const copy = () => {
    void navigator.clipboard?.writeText(path).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    });
  };

  const head = (
    <header className="rmv-dhead">
      <h2 className="rmv-dpath" title={path}>
        {path || "(root)"}
      </h2>
      <div className="rmv-drow">
        <Button size="sm" variant="ghost" onClick={copy} aria-label="Copy path">
          {copied ? "Copied" : "Copy path"}
        </Button>
        <Button size="sm" variant="ghost" onClick={onClose} aria-label="Close details">
          ✕
        </Button>
      </div>
    </header>
  );

  if (file === undefined) {
    const count = model.paths.filter((p) => p.startsWith(`${path}/`)).length;
    return (
      <aside className="rmv-details" aria-label="Details">
        {head}
        <p>
          Folder · {count} {count === 1 ? "file" : "files"}
        </p>
        <Button size="sm" onClick={() => onExpand(path)}>
          Expand folder
        </Button>
      </aside>
    );
  }

  const f = model.graph.files[file]!;
  const facts = fileFacts(model, file);
  const cycle = model.cycleOf[file]!;
  const reasons = entryReasons(model, file);
  const sourceUrl = host.getSourceUrl?.(path) ?? null;

  return (
    <aside className="rmv-details" aria-label="Details">
      {head}
      {flags.length > 0 && (
        <section className="rmv-liveflags" aria-label="Health flags">
          <ul>
            {flags.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
          {onFix && (
            <Button size="sm" variant="primary" onClick={onFix}>
              Fix this
            </Button>
          )}
        </section>
      )}
      <p className="rmv-drow">
        <Badge>{f.kind}</Badge>
        <Badge>{f.lang}</Badge>
        <span className="rmv-muted">{f.loc.toLocaleString("en-US")} lines</span>
      </p>
      <div className="rmv-drow">
        <Button size="sm" onClick={() => onFocus(path)}>
          Focus
        </Button>
        <Button size="sm" onClick={() => onPathFrom(path)}>
          Find path from here
        </Button>
        {repo && (
          <a className="rm-btn rm-btn-secondary rm-btn-sm" href={githubBlobUrl(repo, path)} target="_blank" rel="noopener noreferrer">
            Open on GitHub
          </a>
        )}
        {host.openFile && (
          <Button size="sm" onClick={() => host.openFile!(path)}>
            Open file
          </Button>
        )}
      </div>
      {cycle >= 0 && (
        <p className="rmv-warn">
          In a dependency cycle with {model.graph.cycles[cycle]!.length - 1} other {model.graph.cycles[cycle]!.length === 2 ? "file" : "files"}.
        </p>
      )}
      {reasons.length > 0 && <p className="rmv-muted">Entry point: {reasons.join(", ")}</p>}
      <FileList title="Imports" files={facts.imports} model={model} onSelect={onSelect} typeOnly={facts.typeOnly} />
      {facts.packages.length > 0 && (
        <section className="rmv-dsec">
          <h3>
            Packages <span className="rmv-muted">({facts.packages.length})</span>
          </h3>
          <ul className="rmv-dlist">
            {facts.packages.map((p) => (
              <li key={p} className="rmv-mono">
                {p}
              </li>
            ))}
          </ul>
        </section>
      )}
      <FileList title="Imported by" files={facts.importedBy} model={model} onSelect={onSelect} />
      {sourceUrl && (
        <section className="rmv-dsec">
          <Button size="sm" variant="ghost" aria-expanded={peekOpen} onClick={() => setPeekOpen((v) => !v)}>
            {peekOpen ? "Hide source" : "Peek at source"}
          </Button>
          {peekOpen && <SourcePeek url={sourceUrl} />}
        </section>
      )}
      {repo && (
        <p>
          <a
            className="rmv-link"
            href={wrongEdgeIssueUrl({ ...repo, file: path })}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => host.analytics?.("wrong_edge_reported", { file: path })}
          >
            Report a problem with this file&apos;s edges
          </a>
        </p>
      )}
    </aside>
  );
}
