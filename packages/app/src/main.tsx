import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { RepoGraph } from "@repomind/core/graph";
import "@repomind/ui/tokens.css";
import "@repomind/ui/ui.css";
import "@repomind/viewer/viewer.css";
import "./app.css";
import { LiveClient } from "./api";
import { LiveApp, StaticApp } from "./App";
import { takeToken } from "./live";

// Follow the system theme (the map's tokens default to light).
const dark = window.matchMedia("(prefers-color-scheme: dark)");
const applyTheme = () => (document.documentElement.dataset.theme = dark.matches ? "dark" : "light");
applyTheme();
dark.addEventListener("change", applyTheme);

const root = createRoot(document.getElementById("root")!);
const render = (node: React.ReactNode) => root.render(<StrictMode>{node}</StrictMode>);

async function isLiveServer(): Promise<boolean> {
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    return res.ok && ((await res.json()) as { name?: string }).name === "repomind-live";
  } catch {
    return false;
  }
}

async function main() {
  if (window.__REPOMIND_GRAPH__) return render(<StaticApp graph={window.__REPOMIND_GRAPH__} />);
  if (await isLiveServer()) {
    const { token, clean } = takeToken(location.href, sessionStorage);
    if (clean) history.replaceState(null, "", clean);
    if (!token) {
      return render(
        <p className="app-center">
          Open the link <code>repomind live</code> printed: it carries this run&apos;s access token.
        </p>,
      );
    }
    return render(<LiveApp client={new LiveClient(token)} />);
  }
  const res = await fetch("./graph.json", { cache: "no-store" }).catch(() => null);
  if (res?.ok) return render(<StaticApp graph={(await res.json()) as RepoGraph} />);
  render(<p className="app-center">No graph to show. Run <code>repomind live</code> and open the link it prints.</p>);
}

void main();
