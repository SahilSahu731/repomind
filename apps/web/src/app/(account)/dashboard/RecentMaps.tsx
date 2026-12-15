"use client";

import Link from "next/link";
import { FolderGit2 } from "lucide-react";
import { absoluteTime, relativeTime, useRecentMaps } from "@/lib/useRecentMaps";

/** Recently viewed maps as cards, newest first (RM-0704). */
export function RecentMaps() {
  const maps = useRecentMaps();
  if (maps.length === 0) {
    return (
      <div className="dash-empty">
        <FolderGit2 size={24} strokeWidth={1.5} aria-hidden="true" />
        <p>No maps yet. Map a repository above and it shows up here.</p>
      </div>
    );
  }
  return (
    <ul className="dash-recent">
      {maps.map((m) => (
        <li key={`${m.owner}/${m.repo}`}>
          <Link href={`/${m.owner}/${m.repo}`} className="dash-recent-card">
            <span className="dash-recent-icon" aria-hidden="true">
              {m.repo.slice(0, 1).toUpperCase()}
            </span>
            <span className="dash-recent-text">
              <span className="dash-recent-name">
                <span className="dash-recent-owner">{m.owner}/</span>
                {m.repo}
              </span>
              <span className="dash-recent-when" title={absoluteTime(m.at)}>
                Viewed {relativeTime(m.at)}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
