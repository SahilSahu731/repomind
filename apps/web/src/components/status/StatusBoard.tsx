"use client";

import { useCallback, useEffect, useState } from "react";
import type { HealthApiResponse, HealthSnapshot, HealthState } from "@/types/health";

const POLL_MS = 30_000;

const HEADLINE: Record<HealthState | "unreachable", { title: string; text: string }> = {
  operational: { title: "Everything is working", text: "Maps load and new analyses are running." },
  degraded: { title: "Some things are slow", text: "Maps load, but new analyses may take longer than usual." },
  outage: { title: "Something is down", text: "Some requests are failing. Maps that were already built may still load." },
  unreachable: { title: "We can't reach the health check", text: "The site or your connection may be down. This page retries every 30 seconds." },
};

function age(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return "none in the last hour";
  if (seconds < 90) return `${Math.round(seconds)} s ago`;
  return `${Math.round(seconds / 60)} min ago`;
}

/** Live `/api/health` data (RM-0805, 08 §5), polled every 30 s. */
export function StatusBoard() {
  const [data, setData] = useState<HealthSnapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/health", { cache: "no-store" });
      const body = (await res.json()) as HealthApiResponse;
      if (!body.data) throw new Error("No health data");
      setData(body.data);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const first = window.setTimeout(() => void refresh(), 0);
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [refresh]);

  const state = failed ? "unreachable" : (data?.status ?? null);
  const headline = state ? HEADLINE[state] : { title: "Checking…", text: "Asking every service how it is doing." };

  return (
    <>
      <div className="lx-status-now" role="status" aria-live="polite">
        <span className="lx-status-dot" data-state={state === "unreachable" ? "outage" : (state ?? "")} aria-hidden="true" />
        <div>
          <h2>{headline.title}</h2>
          <p>{headline.text}</p>
        </div>
      </div>

      {data && (
        <ul className="lx-status-list" aria-label="Services">
          {data.services.map((s) => (
            <li key={s.name}>
              <span className="lx-status-dot" data-state={s.state} aria-hidden="true" />
              <span>
                <strong>{s.name}</strong> · {s.detail}
              </span>
              <span className="lx-status-label">{s.state}</span>
            </li>
          ))}
          {data.worker && (
            <li>
              <span className="lx-status-dot" data-state={data.worker.heartbeatAgeSeconds !== null && data.worker.heartbeatAgeSeconds <= 120 ? "operational" : "degraded"} aria-hidden="true" />
              <span>
                <strong>Worker heartbeat</strong> · last {age(data.worker.heartbeatAgeSeconds)}, {data.worker.runningJobs.toLocaleString("en-US")} running
              </span>
              <span className="lx-status-label">{data.worker.workers.toLocaleString("en-US")} online</span>
            </li>
          )}
          {data.queue && (
            <li>
              <span className="lx-status-dot" data-state={data.queue.oldestQueuedSeconds > 3600 ? "degraded" : "operational"} aria-hidden="true" />
              <span>
                <strong>Queue</strong> · {data.queue.ready.toLocaleString("en-US")} waiting, oldest {age(data.queue.oldestQueuedSeconds)}
              </span>
              <span className="lx-status-label">{data.queue.running.toLocaleString("en-US")} running</span>
            </li>
          )}
        </ul>
      )}

      <div className="lx-status-actions">
        <button type="button" onClick={() => void refresh()} disabled={loading}>
          {loading ? "Checking…" : "Check now"}
        </button>
        {data && (
          <span>
            Checked <time dateTime={data.timestamp}>{new Date(data.timestamp).toLocaleTimeString("en-US")}</time>
          </span>
        )}
      </div>
    </>
  );
}
