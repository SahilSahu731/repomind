"use client";

import { useSyncExternalStore } from "react";
import { readRecentMaps, type RecentMap } from "@/lib/recentMaps";

/** Recently viewed maps from this browser, kept in step across tabs. Empty while server rendering. */

const KEY = "rm-recent-maps";
const EMPTY: RecentMap[] = [];
let cache: { raw: string | null; list: RecentMap[] } = { raw: null, list: EMPTY };

function snapshot(): RecentMap[] {
  const raw = localStorage.getItem(KEY);
  if (raw !== cache.raw) cache = { raw, list: readRecentMaps() };
  return cache.list;
}

function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}

export function useRecentMaps(): RecentMap[] {
  return useSyncExternalStore(subscribe, snapshot, () => EMPTY);
}

/** "just now", "5 min ago", "3 h ago", "2 days ago", then the date (02 §13). */
export function relativeTime(at: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return d === 1 ? "yesterday" : `${d} days ago`;
  return new Date(at).toLocaleDateString(undefined, { dateStyle: "medium" });
}

export const absoluteTime = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
