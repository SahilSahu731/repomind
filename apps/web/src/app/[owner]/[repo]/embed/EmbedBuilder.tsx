"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, Input, Tabs } from "@repomind/ui";
import { track } from "@/lib/analytics";
import {
  BADGE_METRICS,
  badgeSearch,
  DEFAULT_EMBED,
  embedSearch,
  HIDE_KINDS,
  MAX_DEPTH,
  MAX_LABEL,
  parseEmbedQuery,
  snippets,
  WIDTH,
  type BadgeMetricOption,
  type BadgeQuery,
  type EmbedQuery,
  type HideKind,
  type Snippets,
} from "@/lib/embed/options";

const HIDE_LABELS: Record<HideKind, string> = {
  tests: "Tests",
  stories: "Stories",
  config: "Config files",
  types: "Type declarations",
  generated: "Generated files",
  assets: "Assets",
};
const METRIC_LABELS: Record<BadgeMetricOption, string> = { map: "Link to the map", files: "Files", cycles: "Import cycles", packages: "Packages" };
const FORMATS = [
  { id: "html", label: "HTML (light and dark)" },
  { id: "markdown", label: "Markdown" },
  { id: "badge", label: "Badge" },
] as const satisfies readonly { id: keyof Snippets; label: string }[];

type PreviewState = "loading" | "ready" | "pending" | "unavailable" | "error";

/** The value, once it has stopped changing for `ms`. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}

/**
 * The picture at `url`, fetched rather than linked so the page can read its state header and ask
 * again while the first map is being made.
 */
function usePicture(url: string): { src: string | null; state: PreviewState } {
  const [picture, setPicture] = useState<{ src: string | null; state: PreviewState }>({ src: null, state: "loading" });
  useEffect(() => {
    const abort = new AbortController();
    let retry: ReturnType<typeof setTimeout> | undefined;
    const load = async (again: boolean) => {
      try {
        const res = await fetch(url, { signal: abort.signal, cache: again ? "no-store" : "default" });
        const raw = res.headers.get("x-repomind-state");
        const state: PreviewState = raw === "ready" || raw === "pending" ? raw : raw === "unavailable" || raw === "invalid" ? "unavailable" : "error";
        const src = URL.createObjectURL(new Blob([await res.text()], { type: "image/svg+xml" }));
        if (abort.signal.aborted) return URL.revokeObjectURL(src);
        setPicture((old) => {
          if (old.src) URL.revokeObjectURL(old.src);
          return { src, state };
        });
        if (state === "pending") retry = setTimeout(() => void load(true), 4_000);
      } catch {
        if (!abort.signal.aborted) setPicture((old) => ({ ...old, state: "error" }));
      }
    };
    void load(false);
    return () => {
      abort.abort();
      clearTimeout(retry);
    };
  }, [url]);
  return picture;
}

const STATUS: Record<PreviewState, string> = {
  loading: "Drawing the preview…",
  ready: "",
  pending: "The first map is being made. The preview updates by itself.",
  unavailable: "This is what readers would see. Check the options, and that the repository is public.",
  error: "The preview couldn't load. The snippets still work once RepoMind is reachable.",
};

/** A labelled control. The hint is its description, not part of its name. */
function Field({ label, hint, children }: { label: string; hint?: string; children: (aria: { id: string; "aria-describedby"?: string }) => ReactNode }) {
  const id = useId();
  return (
    <div className="rm-field">
      <label htmlFor={id}>{label}</label>
      {children({ id, ...(hint ? { "aria-describedby": `${id}-hint` } : {}) })}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}

export function EmbedBuilder({ owner, repo, site }: { owner: string; repo: string; site: string }) {
  const [options, setOptions] = useState<EmbedQuery>(DEFAULT_EMBED);
  const [width, setWidth] = useState(String(WIDTH.default));
  const [badge, setBadge] = useState<BadgeQuery>({ metric: "map", label: null, ref: "" });
  const [scheme, setScheme] = useState<"light" | "dark">("light");
  const [format, setFormat] = useState<keyof Snippets>("html");
  const [copied, setCopied] = useState<keyof Snippets | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(copyTimer.current), []);

  const set = (patch: Partial<EmbedQuery>) => setOptions((o) => ({ ...o, ...patch }));
  const widthOk = /^\d+$/.test(width) && Number(width) >= WIDTH.min && Number(width) <= WIDTH.max;

  // The same parser as the endpoint: what doesn't parse here would be an error image there.
  const { query, problem } = useMemo(() => {
    const wanted = { ...options, width: widthOk ? Number(width) : WIDTH.default };
    try {
      return { query: parseEmbedQuery(new URLSearchParams(embedSearch(wanted))), problem: null };
    } catch (error) {
      return { query: { ...wanted, focus: "" }, problem: (error as Error).message };
    }
  }, [options, width, widthOk]);

  const base = `/${owner}/${repo}`;
  // The HTML and badge snippets follow the reader's theme; Markdown has the one chosen here.
  const theme = format === "markdown" && options.theme !== "auto" ? options.theme : scheme;
  const map = usePicture(useSettled(`${base}/embed.svg${embedSearch({ ...query, theme })}`, 400));
  const shield = usePicture(useSettled(`${base}/badge.svg${badgeSearch(badge)}`, 400));
  const code = snippets(site, owner, repo, query, badge)[format];

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      return; // No clipboard permission: the text can still be selected.
    }
    setCopied(format);
    clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied(null), 2_000);
    // A map that isn't public (or isn't known to be) is never named.
    track("embed_snippet_copied", { format }, { repo: { owner, name: repo, isPrivate: map.state !== "ready" } });
  };

  return (
    <div className="rm-embed-grid">
      <form className="rm-embed-form" onSubmit={(e) => e.preventDefault()} aria-label="Embed options">
        <fieldset>
          <legend>Map</legend>
          <Field label="Folder" hint="Show only what is inside it, such as packages/ui.">
            {(a) => (
            <Input {...a} value={options.focus} onChange={(e) => set({ focus: e.target.value })} placeholder="Whole repository" invalid={problem !== null} spellCheck={false} autoCapitalize="off" />
            )}
          </Field>
          {problem && (
            <p className="rm-embed-problem" role="alert">
              {problem}
            </p>
          )}
          <Field label="Folder levels" hint="Automatic picks the most detail that stays readable.">
            {(a) => (
            <select {...a} className="rm-input" value={options.depth ?? ""} onChange={(e) => set({ depth: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Automatic</option>
              {Array.from({ length: MAX_DEPTH }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </select>
            )}
          </Field>
          <Field label="Branch or tag">
            {(a) => (
            <Input {...a} value={options.ref} onChange={(e) => set({ ref: e.target.value.trim() })} placeholder="Default branch" spellCheck={false} autoCapitalize="off" />
            )}
          </Field>
          <Field label="Width in pixels" hint={`From ${WIDTH.min} to ${WIDTH.max}.`}>
            {(a) => (
            <Input {...a} type="number" min={WIDTH.min} max={WIDTH.max} step={50} value={width} onChange={(e) => setWidth(e.target.value)} invalid={!widthOk} />
            )}
          </Field>
          <Field label="Theme" hint="For Markdown only. The HTML snippet follows the reader’s GitHub theme.">
            {(a) => (
            <select {...a} className="rm-input" value={options.theme} onChange={(e) => set({ theme: e.target.value as EmbedQuery["theme"] })}>
              <option value="auto">Follow the reader’s system</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
            )}
          </Field>
        </fieldset>
        <fieldset>
          <legend>Leave out</legend>
          <div className="rm-embed-checks">
            {HIDE_KINDS.map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={options.hide.includes(k)}
                  onChange={(e) => set({ hide: HIDE_KINDS.filter((x) => (x === k ? e.target.checked : options.hide.includes(x))) })}
                />
                {HIDE_LABELS[k]}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Badge</legend>
          <Field label="Shows">
            {(a) => (
            <select {...a} className="rm-input" value={badge.metric} onChange={(e) => setBadge((b) => ({ ...b, metric: e.target.value as BadgeMetricOption }))}>
              {BADGE_METRICS.map((m) => (
                <option key={m} value={m}>
                  {METRIC_LABELS[m]}
                </option>
              ))}
            </select>
            )}
          </Field>
          <Field label="Label">
            {(a) => (
            <Input {...a} value={badge.label ?? ""} maxLength={MAX_LABEL} onChange={(e) => setBadge((b) => ({ ...b, label: e.target.value || null }))} placeholder="repomind" />
            )}
          </Field>
        </fieldset>
      </form>

      <div className="rm-embed-out">
        <section aria-labelledby="rm-embed-snippet">
          <h2 id="rm-embed-snippet" className="sr-only">
            Snippet
          </h2>
          <Tabs tabs={FORMATS} value={format} onChange={setFormat} label="Snippet format" />
          <div className="rm-embed-code">
            <pre tabIndex={0} aria-label={`${FORMATS.find((f) => f.id === format)!.label} snippet`}>
              <code>{code}</code>
            </pre>
            <Button variant="primary" size="sm" onClick={() => void copy()}>
              {copied === format ? "Copied" : "Copy"}
            </Button>
          </div>
        </section>

        <section aria-labelledby="rm-embed-preview">
          <div className="rm-embed-bar">
            <h2 id="rm-embed-preview">Preview</h2>
            <div role="group" aria-label="Preview background" className="rm-embed-scheme">
              {(["light", "dark"] as const).map((c) => (
                <button key={c} type="button" aria-pressed={scheme === c} onClick={() => setScheme(c)}>
                  {c === "light" ? "GitHub light" : "GitHub dark"}
                </button>
              ))}
            </div>
          </div>
          <div className="rm-embed-readme" data-scheme={scheme} aria-busy={map.state === "loading"}>
            <p className="rm-embed-file">README.md</p>
            <div className="rm-embed-page">
              <p className="rm-embed-h">{repo}</p>
              {/* eslint-disable @next/next/no-img-element -- blob URLs of our own SVGs */}
              {shield.src && <img src={shield.src} alt={`Badge preview for ${owner}/${repo}`} data-testid="badge-preview" />}
              {map.src && <img src={map.src} alt={`Architecture map preview of ${owner}/${repo}`} data-testid="map-preview" />}
              {/* eslint-enable @next/next/no-img-element */}
            </div>
          </div>
          <p className="rm-embed-status" role="status">
            {STATUS[map.state]}
          </p>
        </section>
      </div>
    </div>
  );
}
