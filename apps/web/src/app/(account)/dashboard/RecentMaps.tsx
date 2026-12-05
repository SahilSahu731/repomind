"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { EmptyState } from "@repomind/ui";
import { readRecentMaps, type RecentMap } from "@/lib/recentMaps";

const when = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

const noop = () => () => {};
let cache: { raw: string | null; list: RecentMap[] } = { raw: null, list: [] };
function snapshot(): RecentMap[] {
  const raw = localStorage.getItem("rm-recent-maps");
  if (raw !== cache.raw) cache = { raw, list: readRecentMaps() };
  return cache.list;
}
const EMPTY: RecentMap[] = [];

export function RecentMaps() {
  const maps = useSyncExternalStore(noop, snapshot, () => EMPTY);
  if (maps.length === 0) {
    return (
      <EmptyState
        action={
          <Link className="rm-btn rm-btn-secondary rm-btn-md" href="/dashboard#search">
            Map a repository
          </Link>
        }
      >
        Maps you open in this browser show up here.
      </EmptyState>
    );
  }
  return (
    <ul className="acct-grid">
      {maps.map((m) => (
        <li key={`${m.owner}/${m.repo}`}>
          <Link href={`/${m.owner}/${m.repo}`}>
            <strong>
              {m.owner}/{m.repo}
            </strong>
            <span className="acct-muted">Viewed {when(m.at)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
