"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { parseGitHubRepository, repoMindPath } from "@repomind/github";
import { ArrowGlyph, ForkGlyph, SearchGlyph, StarGlyph } from "../icons/Glyphs";

const SUGGESTIONS = ["vercel/next.js", "facebook/react", "sindresorhus/ky", "honojs/hono"];

interface RepoInfo {
  fullName: string;
  description: string | null;
  stars: number;
  forks: number;
  language: string | null;
  avatar: string;
  defaultBranch: string;
}

type State =
  | { kind: "idle" }
  | { kind: "invalid" }
  | { kind: "loading"; name: string }
  | { kind: "found"; repo: RepoInfo; path: string }
  | { kind: "missing"; name: string }
  | { kind: "error"; name: string };

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

/**
 * Type `owner/repo` or paste any GitHub URL. Looks the repository up on GitHub's public API so
 * people see it's real, then shows the RepoMind URL it maps to.
 */
export function RepoSearch({ host }: { host: string }) {
  const [value, setValue] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const typing = (e.target as HTMLElement)?.closest("input, textarea, [contenteditable]");
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function lookup(raw: string) {
    const parsed = parseGitHubRepository(raw);
    if (!parsed) {
      setState({ kind: "invalid" });
      return;
    }
    const name = `${parsed.owner}/${parsed.repo}`;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setState({ kind: "loading", name });
    try {
      const res = await fetch(`https://api.github.com/repos/${name}`, {
        signal: ctrl.signal,
        headers: { Accept: "application/vnd.github+json" },
      });
      if (res.status === 404) return setState({ kind: "missing", name });
      if (!res.ok) return setState({ kind: "error", name });
      const d = await res.json();
      setState({
        kind: "found",
        path: repoMindPath({ owner: d.owner.login, repo: d.name }),
        repo: {
          fullName: d.full_name,
          description: d.description,
          stars: d.stargazers_count,
          forks: d.forks_count,
          language: d.language,
          avatar: d.owner.avatar_url,
          defaultBranch: d.default_branch,
        },
      });
    } catch (err) {
      if ((err as Error).name !== "AbortError") setState({ kind: "error", name });
    }
  }

  return (
    <div className="lx-search-wrap" id="search">
      <form
        className={`lx-search ${state.kind === "loading" ? "is-loading" : ""}`}
        role="search"
        data-glow
        onSubmit={(e) => {
          e.preventDefault();
          void lookup(value);
        }}
      >
        <SearchGlyph size={22} className="lx-search-icon" />
        <label htmlFor="repo-input" className="sr-only">
          GitHub repository
        </label>
        <input
          ref={inputRef}
          id="repo-input"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (state.kind === "invalid") setState({ kind: "idle" });
          }}
          onPaste={(e) => {
            const text = e.clipboardData.getData("text");
            if (parseGitHubRepository(text)) {
              e.preventDefault();
              setValue(text.trim());
              void lookup(text);
            }
          }}
          placeholder="Paste a GitHub URL or type owner/repo"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={state.kind === "invalid"}
          aria-describedby="repo-result"
        />
        <kbd className="lx-kbd" aria-hidden="true">
          /
        </kbd>
        <button type="submit" className="lx-search-go" aria-label="Look up repository" data-magnet>
          {state.kind === "loading" ? <span className="lx-spinner" aria-hidden="true" /> : <ArrowGlyph size={18} />}
        </button>
      </form>

      <p className="lx-suggest">
        <span>Try</span>
        {SUGGESTIONS.map((s, n) => (
          <Fragment key={s}>
            {n > 0 && <i aria-hidden="true">·</i>}
            <button
              type="button"
              onClick={() => {
                setValue(s);
                void lookup(s);
              }}
            >
              {s}
            </button>
          </Fragment>
        ))}
      </p>

      <div id="repo-result" aria-live="polite" className="lx-result-slot">
        {state.kind === "invalid" && <p className="lx-result-msg">That doesn’t look like a GitHub repository. Try “owner/repo”.</p>}
        {state.kind === "missing" && (
          <p className="lx-result-msg">
            <code>{state.name}</code> wasn’t found. It may be private or misspelled.
          </p>
        )}
        {state.kind === "error" && <p className="lx-result-msg">GitHub didn’t answer just now (rate limit?). Try again in a minute.</p>}
        {state.kind === "found" && (
          <div className="lx-result">
            {/* eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, tiny */}
            <img src={`${state.repo.avatar}&s=96`} alt="" width={44} height={44} />
            <div className="lx-result-main">
              <p className="lx-result-name">{state.repo.fullName}</p>
              {state.repo.description && <p className="lx-result-desc">{state.repo.description}</p>}
              <p className="lx-result-meta">
                {state.repo.language && (
                  <span>
                    <i className="lx-lang-dot" /> {state.repo.language}
                  </span>
                )}
                <span>
                  <StarGlyph size={13} /> {compact.format(state.repo.stars)}
                </span>
                <span>
                  <ForkGlyph size={13} /> {compact.format(state.repo.forks)}
                </span>
                <span>branch {state.repo.defaultBranch}</span>
              </p>
            </div>
            <div className="lx-result-url">
              <span className="lx-result-label">Map URL</span>
              <code>
                {host}
                {state.path}
              </code>
              <span className="lx-result-soon">Opens when maps launch</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
