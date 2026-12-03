"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Search } from "lucide-react";
import { parseGitHubRepository, repoMindPath } from "@repomind/github";
import { track } from "@/lib/analytics";

const EXAMPLES = ["vercel/next.js", "shadcn-ui/ui", "honojs/hono"];

/** `owner/repo` or any GitHub URL, then straight to the map. `/` or ⌘K focuses it. */
export function RepoSearch({ host, tone = "dark" }: { host: string; tone?: "dark" | "light" }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [going, setGoing] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dark = tone === "dark";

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

  function open(raw: string, how: "typed" | "example") {
    const parsed = parseGitHubRepository(raw);
    if (!parsed) {
      setInvalid(true);
      return;
    }
    const name = `${parsed.owner}/${parsed.repo}`;
    track("repo_submitted", { location: "landing", how, repo: name });
    setGoing(name);
    router.push(repoMindPath(parsed));
  }

  return (
    <div className="w-full max-w-[560px]">
      <form
        role="search"
        className={`flex items-center gap-2 rounded-full p-1.5 pl-5 ring-1 transition-all duration-300 ${
          dark
            ? `bg-white/[.06] focus-within:bg-white/[.09] ${invalid ? "ring-red-400/70" : "ring-white/15 focus-within:ring-white/40"}`
            : `bg-white shadow-[0_12px_40px_-18px_rgba(42,15,24,.35)] ${invalid ? "ring-red-500/60" : "ring-line-2 focus-within:ring-ink/40"}`
        }`}
        onSubmit={(e) => {
          e.preventDefault();
          open(value, "typed");
        }}
      >
        <Search className={`size-[18px] flex-none ${dark ? "text-white/55" : "text-dim"}`} aria-hidden />
        <label htmlFor={`repo-input-${tone}`} className="sr-only">
          GitHub repository URL or owner/repo
        </label>
        <span className={`font-hm-mono hidden text-[14.5px] sm:inline ${dark ? "text-white/45" : "text-dim"}`} aria-hidden>
          github.com/
        </span>
        <input
          ref={inputRef}
          id={`repo-input-${tone}`}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setInvalid(false);
          }}
          onPaste={(e) => {
            const parsed = parseGitHubRepository(e.clipboardData.getData("text"));
            if (parsed) {
              e.preventDefault();
              setValue(`${parsed.owner}/${parsed.repo}`);
              setInvalid(false);
            }
          }}
          placeholder="owner/repo"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-invalid={invalid || undefined}
          aria-describedby={`repo-result-${tone}`}
          className={`font-hm-mono min-w-0 flex-1 bg-transparent py-2.5 text-[14.5px] outline-none ${dark ? "text-white placeholder:text-white/35" : "text-ink placeholder:text-dim/70"}`}
        />
        <kbd className={`font-hm-mono hidden rounded-md border px-1.5 py-0.5 text-[11px] md:inline ${dark ? "border-white/15 text-white/50" : "border-line-2 text-dim"}`} aria-hidden>
          /
        </kbd>
        <button
          type="submit"
          className={`group inline-flex flex-none items-center gap-1.5 rounded-full px-5 py-2.5 text-[14px] font-medium transition-all duration-300 ${
            dark ? "bg-white text-ink hover:shadow-[0_0_0_4px_rgba(255,255,255,.14)]" : "bg-plum text-white hover:shadow-[0_0_0_4px_rgba(201,160,74,.25)]"
          }`}
        >
          {going ? "Opening…" : "Map it"} <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
        </button>
      </form>
      <p className={`mt-3.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 pl-5 text-[13px] ${dark ? "text-white/50" : "text-dim"}`}>
        <span>Try</span>
        {EXAMPLES.map((s, n) => (
          <Fragment key={s}>
            {n > 0 && (
              <i aria-hidden className={dark ? "text-white/20" : "text-line-2"}>
                ·
              </i>
            )}
            <button
              type="button"
              onClick={() => open(s, "example")}
              className={`font-hm-mono underline-offset-4 transition-colors hover:underline ${dark ? "text-white/80 hover:text-gold-2" : "text-ink-2 hover:text-gold-ink"}`}
            >
              {s}
            </button>
          </Fragment>
        ))}
      </p>
      <div id={`repo-result-${tone}`} aria-live="polite" className="mt-1.5 min-h-5 pl-5 text-[13px]">
        {invalid && <p className={dark ? "text-red-300" : "text-red-700"}>That isn&rsquo;t a GitHub repository. Enter it as owner/repo, or paste its URL.</p>}
        {going && (
          <p className={dark ? "text-white/65" : "text-ink-2"}>
            Opening {host}/{going}…
          </p>
        )}
      </div>
    </div>
  );
}
