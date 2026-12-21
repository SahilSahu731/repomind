"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { ViewName } from "@repomind/viewer/state";
import { MapClient, type MapClientProps } from "./MapClient";
import { tabFromSearch, type RepoTab } from "./repoTab";
import { OPEN_TAB_EVENT } from "./OpenTabButton";
import { RepoTabs, type RepoTabItem } from "./RepoTabs";

/**
 * The tabbed body of a map page: Overview (server-rendered facts, always in the HTML for crawlers)
 * and the viewer's views (Map, Files, Cycles, …). The tab lives in the URL: `?tab=overview`, or
 * the viewer's own `view` param for everything else, so links and back/forward keep working.
 */

export interface MapWorkspaceProps extends Omit<MapClientProps, "view" | "onViewChange"> {
  initialTab: RepoTab;
  tabs: RepoTabItem[];
  overview: ReactNode;
}

export function MapWorkspace({ initialTab, tabs, overview, ...client }: MapWorkspaceProps) {
  const [tab, setTab] = useState<RepoTab>(initialTab);

  // Back and forward: follow the URL.
  useEffect(() => {
    const onPop = () => {
      const q = new URLSearchParams(location.search);
      setTab(tabFromSearch((k) => q.get(k)));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const choose = useCallback((next: RepoTab) => {
    setTab(next);
    const q = new URLSearchParams(location.search);
    if (next === "overview") q.set("tab", "overview");
    else {
      q.delete("tab");
      // Written before the viewer mounts, so it opens on the chosen view.
      if (next === "map") q.delete("view");
      else q.set("view", next);
    }
    const qs = q.toString();
    const url = `${location.pathname}${qs ? `?${qs}` : ""}`;
    if (url !== location.pathname + location.search) history.pushState(null, "", url);
  }, []);

  // Buttons in server-rendered content (the Overview) ask for a tab.
  useEffect(() => {
    const onOpen = (e: Event) => choose((e as CustomEvent<RepoTab>).detail);
    window.addEventListener(OPEN_TAB_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_TAB_EVENT, onOpen);
  }, [choose]);

  // The viewer changed its own view (command palette, phone default): mirror it in the tabs.
  const onViewChange = useCallback((view: ViewName) => setTab((t) => (t === "overview" ? t : view)), []);

  return (
    <>
      <nav className="rm-repo-nav" aria-label="Repository">
        <RepoTabs tabs={tabs} value={tab} onChange={choose} />
      </nav>
      <section id="rm-panel-overview" role="tabpanel" aria-labelledby="rm-tab-overview" className="rm-repo-overview" hidden={tab !== "overview"}>
        {overview}
      </section>
      {tab !== "overview" && (
        <section id="rm-panel-map" role="tabpanel" aria-labelledby={`rm-tab-${tab}`} className="rm-map-stage">
          <MapClient {...client} view={tab} onViewChange={onViewChange} />
        </section>
      )}
    </>
  );
}
