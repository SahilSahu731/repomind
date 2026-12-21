"use client";

import { useRef, type KeyboardEvent } from "react";
import type { RepoTab } from "./repoTab";

/** The repository's tab bar, GitHub style: an underlined row of views with icons and counts. */

const ICONS: Record<RepoTab, string> = {
  overview: "M2.5 3.5h11M2.5 8h11M2.5 12.5h7",
  map: "M3 3h4v4H3zM9 9h4v4H9zM7 5h3.5v4",
  outline: "M3 3.5h2M3 8h2M3 12.5h2M7 3.5h6M8.5 8h4.5M8.5 12.5h4.5",
  cycles: "M12.5 6.5A5 5 0 0 0 3.6 5M3.5 9.5a5 5 0 0 0 8.9 1.5M3.5 2.5V5H6M12.5 13.5V11H10",
  hotspots: "M8 2.5c2 2.2 3.5 4 3.5 6.2a3.5 3.5 0 0 1-7 0c0-1.3.6-2.3 1.5-3.2.2 1 .7 1.6 1.5 2C7.4 6 7.4 4.3 8 2.5Z",
  entries: "M2.5 8h7M7 5l3 3-3 3M10.5 2.5h3v11h-3",
  path: "M4 4.5a1.5 1.5 0 1 0 0-.01M12 11.5a1.5 1.5 0 1 0 0-.01M4 6v2.5a2 2 0 0 0 2 2h4.5",
};

export interface RepoTabItem {
  id: RepoTab;
  label: string;
  count?: number | null;
}

export function RepoTabs({ tabs, value, onChange }: { tabs: RepoTabItem[]; value: RepoTab; onChange: (tab: RepoTab) => void }) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    const to = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : step ? (i + step + tabs.length) % tabs.length : -1;
    if (to < 0) return;
    e.preventDefault();
    refs.current[to]?.focus();
    onChange(tabs[to]!.id);
  };
  return (
    <div className="rm-repo-tabs" role="tablist" aria-label="Repository views">
      {tabs.map((t, i) => {
        const selected = t.id === value;
        return (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`rm-tab-${t.id}`}
            aria-selected={selected}
            aria-controls={t.id === "overview" ? "rm-panel-overview" : "rm-panel-map"}
            tabIndex={selected ? 0 : -1}
            className="rm-repo-tab"
            onClick={() => onChange(t.id)}
            onKeyDown={(e) => onKey(e, i)}
          >
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path d={ICONS[t.id]} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>{t.label}</span>
            {t.count != null && <span className="rm-repo-tab-count">{t.count.toLocaleString("en-US")}</span>}
          </button>
        );
      })}
    </div>
  );
}
