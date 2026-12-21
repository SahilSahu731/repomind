"use client";

import type { ReactNode } from "react";
import type { RepoTab } from "./repoTab";

/** Event the map workspace listens for, so server-rendered content can switch tabs. */
export const OPEN_TAB_EVENT = "rm:open-tab";

export function OpenTabButton({ tab, children, className }: { tab: RepoTab; children: ReactNode; className?: string }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new CustomEvent<RepoTab>(OPEN_TAB_EVENT, { detail: tab }))}>
      {children}
    </button>
  );
}
