"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, Card, ErrorState, ProgressSteps, type Step } from "@repomind/ui";
import type { JobView } from "@/lib/apiV1/views";

/** Waiting and failure screens for the map page (RM-0605, 01 §8 F1, 02 §10.4). */

export const FEATURED = ["honojs/hono", "vercel/swr", "tanstack/query"] as const;

const STEPS = [
  { id: "fetch", label: "Download" },
  { id: "parse", label: "Parse" },
  { id: "resolve", label: "Resolve imports" },
  { id: "graph", label: "Build graph" },
  { id: "upload", label: "Save" },
] as const;

function stepIndex(step: string | undefined): number {
  if (!step) return -1;
  const i = STEPS.findIndex((s) => step.startsWith(s.id));
  return i;
}

function useElapsed(since: number): number {
  const [now, setNow] = useState(since);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return Math.max(0, Math.round((now - since) / 1000));
}

export function AnalyzingCard({ fullName, job, since, timedOut, onRetry }: { fullName: string; job: JobView | null; since: number; timedOut: boolean; onRetry: () => void }) {
  const elapsed = useElapsed(since);
  const current = job?.status === "running" ? Math.max(0, stepIndex(job.progress?.step)) : -1;
  const steps: Step[] = STEPS.map((s, i) => ({
    id: s.id,
    label: s.label,
    status: job?.status === "failed" && i === current ? "failed" : i < current ? "done" : i === current ? "running" : "pending",
    ...(i === current && job?.progress?.total ? { detail: `${(job.progress.done ?? 0).toLocaleString("en-US")} / ${job.progress.total.toLocaleString("en-US")}` } : {}),
  }));
  if (timedOut) {
    return (
      <div className="rm-map-state">
        <ErrorState title="This is taking longer than usual." code="ANALYSIS_TIMEOUT" action={<Button variant="primary" onClick={onRetry}>Check again</Button>}>
          The analysis is still queued or running. You can leave this page and come back later.
        </ErrorState>
      </div>
    );
  }
  return (
    <div className="rm-map-state">
      <Card className="rm-analyzing" aria-live="polite">
        <h2>Mapping {fullName}</h2>
        <p className="rm-muted">
          {job?.status === "queued" && job.queuePosition !== null ? `In the queue, position ${job.queuePosition}. ` : job?.status === "running" ? "Analyzing. " : "Starting. "}
          {elapsed}s elapsed. You can leave this page; the map will be here when you come back.
        </p>
        <ProgressSteps steps={steps} />
      </Card>
      <FeaturedMaps />
    </div>
  );
}

function FeaturedMaps() {
  return (
    <nav aria-label="Featured maps" className="rm-featured">
      <p className="rm-muted">While you wait, explore a featured map:</p>
      <ul>
        {FEATURED.map((r) => (
          <li key={r}>
            <Link href={`/${r}`}>{r}</Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <span className="rm-copy">
      <code>{text}</code>
      <Button
        size="sm"
        onClick={() =>
          void navigator.clipboard?.writeText(text).then(() => {
            setDone(true);
            setTimeout(() => setDone(false), 1200);
          })
        }
      >
        {done ? "Copied" : "Copy"}
      </Button>
    </span>
  );
}

function useCountdown(until: number | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [until]);
  return until ? Math.max(0, Math.ceil((until - now) / 1000)) : null;
}

export interface MapErrorProps {
  code: string;
  owner: string;
  repo: string;
  retryAt?: number | null;
  onRetry?: () => void;
  onLanguageRequest?: () => void;
  signedIn?: boolean;
}

/** One designed screen per F1 error code. Unknown codes fall back to the generic failure. */
export function MapError({ code, owner, repo, retryAt = null, onRetry, onLanguageRequest }: MapErrorProps) {
  const left = useCountdown(retryAt);
  const [asked, setAsked] = useState(false);
  const github = `https://github.com/${owner}/${repo}`;
  const home = (
    <Link className="rm-btn rm-btn-secondary rm-btn-md" href="/">
      Map another repo
    </Link>
  );
  const body = (() => {
    switch (code) {
      case "REPO_NOT_FOUND":
      case "INVALID_REPO_URL":
        return (
          <ErrorState title={`We couldn't find ${owner}/${repo} on GitHub.`} code={code} action={home}>
            Check the spelling. The website maps public repositories only; for a private one, run <code>npx repomind</code> on your machine.
          </ErrorState>
        );
      case "REF_NOT_FOUND":
        return (
          <ErrorState title="That branch, tag, or commit doesn't exist." code={code} action={<Link className="rm-btn rm-btn-primary rm-btn-md" href={`/${owner}/${repo}`}>Open the default branch</Link>}>
            It may have been deleted or renamed.
          </ErrorState>
        );
      case "REPO_PRIVATE":
        return (
          <ErrorState title="This repository is private." code={code} action={home}>
            The website maps public repositories only. To map this one, run <code>npx repomind</code> in a copy of it on your machine. Nothing is uploaded.
          </ErrorState>
        );
      case "REPO_BLOCKED":
        return (
          <ErrorState title="This repository can't be mapped." code={code} action={home}>
            It was removed from RepoMind at the owner&apos;s request or for a policy reason.
          </ErrorState>
        );
      case "REPO_TOO_LARGE":
        return (
          <ErrorState title="This repository is too large to map online." code={code} action={home}>
            <p>Map it on your machine instead. Nothing is uploaded:</p>
            <Copy text={`git clone --depth 1 ${github} && npx repomind ${repo}`} />
          </ErrorState>
        );
      case "LANGUAGE_UNSUPPORTED":
        return (
          <ErrorState
            title="RepoMind maps JavaScript and TypeScript for now."
            code={code}
            action={
              <Button
                variant="primary"
                disabled={asked}
                onClick={() => {
                  setAsked(true);
                  onLanguageRequest?.();
                }}
              >
                {asked ? "Thanks, we'll count it" : "Tell me when this language is supported"}
              </Button>
            }
          >
            We didn&apos;t find enough JS or TS files in this repository.
          </ErrorState>
        );
      case "REPO_EMPTY":
        return (
          <ErrorState title="This repository is empty." code={code} action={home}>
            There are no files at this commit.
          </ErrorState>
        );
      case "RATE_LIMITED":
        return (
          <ErrorState
            title="You've started a lot of maps recently."
            code={code}
            action={
              <Button variant="primary" disabled={left !== null && left > 0} onClick={onRetry}>
                {left ? `Try again in ${left >= 60 ? `${Math.ceil(left / 60)} min` : `${left}s`}` : "Try again"}
              </Button>
            }
          >
            Featured and already-mapped repos still open instantly. Signing in raises the limit.
          </ErrorState>
        );
      case "UPSTREAM_UNAVAILABLE":
        return (
          <ErrorState title="GitHub or our servers aren't responding." code={code} action={<Button variant="primary" onClick={onRetry}>Try again</Button>}>
            This is usually brief.
          </ErrorState>
        );
      default:
        return (
          <ErrorState title="We couldn't finish this map." code={code} action={<Button variant="primary" onClick={onRetry}>Try again</Button>}>
            Something went wrong during analysis. Retrying usually works; if not, please report it.
          </ErrorState>
        );
    }
  })();
  return (
    <div className="rm-map-state" data-error={code}>
      {body}
    </div>
  );
}
