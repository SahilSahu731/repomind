"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Braces,
  Check,
  CheckCircle2,
  ChevronRight,
  Download,
  FileCode2,
  Files,
  FolderTree,
  GitBranch,
  LayoutDashboard,
  Lightbulb,
  RotateCcw,
  Route,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import {
  createDemoReport,
  demoProjects,
  getDemoConnections,
  getDemoProject,
  searchDemoFiles,
  type DemoProject,
} from "@/lib/demo/projects";

const demoTabs = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "architecture", label: "Dependency map", icon: GitBranch },
  { id: "files", label: "Source explorer", icon: Files },
  { id: "guide", label: "Getting started", icon: Route },
] as const;
type DemoTab = (typeof demoTabs)[number]["id"];

export function DemoWorkspace({ initialProject }: { initialProject?: string }) {
  const [projectId, setProjectId] = useState(initialProject);
  const project = getDemoProject(projectId);
  useEffect(() => {
    const readLocation = () => setProjectId(new URLSearchParams(window.location.search).get("project") ?? undefined);
    readLocation();
    window.addEventListener("popstate", readLocation);
    return () => window.removeEventListener("popstate", readLocation);
  }, [initialProject]);
  return (
    <DemoSession
      key={project.id}
      project={project}
      onProjectChange={(id) => {
        const url = new URL(window.location.href);
        url.searchParams.set("project", id);
        window.history.pushState(null, "", url);
        setProjectId(id);
      }}
    />
  );
}

function DemoSession({
  project,
  onProjectChange,
}: {
  project: DemoProject;
  onProjectChange: (id: string) => void;
}) {
  const [activeTab, setActiveTab] = useState<DemoTab>("overview");
  const [selectedPath, setSelectedPath] = useState(project.files[0].path);
  const [query, setQuery] = useState("");
  const [completed, setCompleted] = useState<string[]>([]);
  const [exportMessage, setExportMessage] = useState("");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const selectedFile =
    project.files.find((file) => file.path === selectedPath) ??
    project.files[0];
  const connections = getDemoConnections(project, selectedFile.path);
  const filteredFiles = searchDemoFiles(project, query);
  const currentTab = demoTabs.find((tab) => tab.id === activeTab)!;

  function resetDemo() {
    setActiveTab("overview");
    setSelectedPath(project.files[0].path);
    setQuery("");
    setCompleted([]);
    setExportMessage("Demo reset. You’re back at the overview.");
  }

  function openFile(path: string) {
    setSelectedPath(path);
    setQuery("");
    setActiveTab("files");
  }

  function onTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let next = index;
    if (["ArrowRight", "ArrowDown"].includes(event.key))
      next = (index + 1) % demoTabs.length;
    else if (["ArrowLeft", "ArrowUp"].includes(event.key))
      next = (index + demoTabs.length - 1) % demoTabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = demoTabs.length - 1;
    else return;
    event.preventDefault();
    setActiveTab(demoTabs[next].id);
    tabRefs.current[next]?.focus();
  }

  function downloadReport() {
    try {
      const url = URL.createObjectURL(
        new Blob([createDemoReport(project)], {
          type: "text/markdown;charset=utf-8",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `repomind-${project.id}-demo.md`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setExportMessage("Demo report downloaded.");
    } catch {
      setExportMessage("The report could not be downloaded. Please try again.");
    }
  }

  return (
    <div className="demo-app">
      <a href="#demo-content" className="demo-skip">
        Skip to report
      </a>
      <header className="demo-topbar">
        <Link href="/" className="demo-brand">
          <BrandMark />
          RepoMind<span>.</span>
        </Link>
        <span className="demo-workspace-label">
          <span />
          Demo workspace
        </span>
        <div className="demo-topbar-actions">
          <Link href="/" className="demo-back">
            <ArrowLeft size={15} />
            Back to site
          </Link>
          <Link href="/login" className="demo-button">
            Analyze your repository
            <ArrowRight size={15} />
          </Link>
        </div>
      </header>
      <div className="demo-banner">
        <Sparkles size={16} />
        <p>
          <strong>You’re in. No account needed.</strong> Explore two example
          projects using curated sample data.
        </p>
        <button type="button" onClick={resetDemo}>
          <RotateCcw size={13} />
          Reset demo
        </button>
      </div>
      <div className="demo-shell">
        <aside className="demo-sidebar">
          <label htmlFor="demo-project">SAMPLE PROJECT</label>
          <select
            id="demo-project"
            value={project.id}
            onChange={(event) => onProjectChange(event.target.value)}
          >
            {demoProjects.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <div className="demo-project-caption">
            <GitBranch size={13} />
            main<span>Sample data</span>
          </div>
          <div
            className="demo-section-tabs"
            role="tablist"
            aria-label="Demo report sections"
          >
            {demoTabs.map((tab, index) => (
              <button
                key={tab.id}
                ref={(node) => {
                  tabRefs.current[index] = node;
                }}
                type="button"
                role="tab"
                id={`demo-tab-${tab.id}`}
                aria-selected={activeTab === tab.id}
                aria-controls="demo-panel"
                tabIndex={activeTab === tab.id ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(event) => onTabKeyDown(event, index)}
              >
                <tab.icon size={17} />
                {tab.label}
                <ChevronRight size={14} />
              </button>
            ))}
          </div>
          <div className="demo-sidebar-help">
            <span className="demo-small-label">TRY THIS</span>
            <button type="button" onClick={() => setActiveTab("architecture")}>
              <span>01</span>Click a node in the map
              <ArrowRight size={13} />
            </button>
            <button type="button" onClick={() => setActiveTab("files")}>
              <span>02</span>Search and read a file
              <ArrowRight size={13} />
            </button>
            <button type="button" onClick={() => setActiveTab("guide")}>
              <span>03</span>Follow the reading path
              <ArrowRight size={13} />
            </button>
          </div>
          <div className="demo-sidebar-bottom">
            <div>
              <Braces size={19} />
              <strong>Your codebase, next.</strong>
            </div>
            <p>Sign in when you’re ready to analyze your own repository.</p>
            <Link href="/login">
              Continue with GitHub
              <ArrowRight size={14} />
            </Link>
          </div>
        </aside>
        <main id="demo-content" className="demo-main">
          <div className="demo-breadcrumb">
            <span>Workspace</span>
            <ChevronRight size={12} />
            <span>{project.name}</span>
            <ChevronRight size={12} />
            <strong>{currentTab.label}</strong>
          </div>
          <div className="demo-page-heading">
            <div>
              <p className="demo-small-label">{project.repository}</p>
              <h1>
                {activeTab === "overview" ? project.name : currentTab.label}
              </h1>
              <p>
                {activeTab === "overview"
                  ? "A codebase you can actually explore. Start anywhere."
                  : activeTab === "architecture"
                    ? "Select a file to trace what it imports and what depends on it."
                    : activeTab === "files"
                      ? "Search the example project, read the source, and understand each file’s role."
                      : "A practical reading path. Open the files and track your progress."}
              </p>
            </div>
            <button
              type="button"
              onClick={downloadReport}
              className="demo-export"
            >
              <Download size={15} />
              Export report
            </button>
          </div>
          <p className="demo-export-message" role="status">
            {exportMessage}
          </p>
          <div
            role="tabpanel"
            id="demo-panel"
            aria-labelledby={`demo-tab-${activeTab}`}
            tabIndex={0}
            className="demo-active-panel"
          >
            {activeTab === "overview" && (
              <>
                <div className="demo-stat-grid">
                  {[
                    [
                      String(project.files.length),
                      "Files in this sample",
                      FileCode2,
                    ],
                    [
                      String(project.connections.length),
                      "Import relationships",
                      GitBranch,
                    ],
                    [
                      String(project.modules.length),
                      "Architectural layers",
                      FolderTree,
                    ],
                    [
                      String(project.guide.length),
                      "Steps to get started",
                      Route,
                    ],
                  ].map(([value, label, Icon]) => {
                    const StatIcon = Icon as typeof FileCode2;
                    return (
                      <div className="demo-stat" key={String(label)}>
                        <StatIcon size={18} />
                        <strong>{String(value)}</strong>
                        <span>{String(label)}</span>
                      </div>
                    );
                  })}
                </div>
                <section className="demo-overview-card">
                  <div className="demo-card-heading">
                    <div>
                      <span className="demo-small-label">THE BIG PICTURE</span>
                      <h2>From a file tree to a mental model.</h2>
                    </div>
                    <span className="demo-pill">Illustrative project</span>
                  </div>
                  <p>{project.description}</p>
                  <div className="demo-stack">
                    {project.stack.map((tech) => (
                      <span key={tech}>{tech}</span>
                    ))}
                  </div>
                  <div className="demo-layer-flow">
                    {project.modules.map((module, index) => (
                      <button
                        key={module.name}
                        type="button"
                        onClick={() => {
                          setSelectedPath(
                            project.files.find(
                              (file) => file.layer === module.name,
                            )!.path,
                          );
                          setActiveTab("architecture");
                        }}
                      >
                        <span className="demo-small-label">0{index + 1}</span>
                        <FolderTree size={19} />
                        <strong>{module.name}</strong>
                        <small>{module.directory}</small>
                        <ArrowRight size={16} />
                      </button>
                    ))}
                  </div>
                  <div className="demo-insight">
                    <Lightbulb size={18} />
                    <p>
                      <strong>One thing worth noticing</strong>
                      {project.insight}
                    </p>
                  </div>
                </section>
                <div className="demo-next-grid">
                  <button
                    type="button"
                    onClick={() => setActiveTab("architecture")}
                  >
                    <span className="demo-next-icon">
                      <GitBranch size={23} />
                    </span>
                    <span>
                      <strong>Follow the connections</strong>
                      <small>Select nodes and trace imports.</small>
                    </span>
                    <ArrowRight size={18} />
                  </button>
                  <button type="button" onClick={() => setActiveTab("guide")}>
                    <span className="demo-next-icon">
                      <Route size={23} />
                    </span>
                    <span>
                      <strong>Find your starting point</strong>
                      <small>Work through a guided reading path.</small>
                    </span>
                    <ArrowRight size={18} />
                  </button>
                </div>
              </>
            )}
            {activeTab === "architecture" && (
              <div className="demo-map-layout">
                <div className="demo-map-card">
                  <div className="demo-card-heading">
                    <h2>How the files connect</h2>
                    <span className="demo-pill">
                      {project.connections.length} imports
                    </span>
                  </div>
                  <p className="demo-map-instruction">
                    Select a node. Arrows point from a file to the file it
                    imports.
                  </p>
                  <div
                    className="demo-map-scroll"
                    role="region"
                    aria-label="Scrollable dependency map"
                    tabIndex={0}
                  >
                    <DependencyMap
                      project={project}
                      selectedPath={selectedPath}
                      onSelect={setSelectedPath}
                    />
                  </div>
                  <div className="demo-map-legend">
                    <span>
                      <i />
                      Selected file
                    </span>
                    <span>
                      <i />
                      Connected file
                    </span>
                    <span>
                      <i />
                      Other file
                    </span>
                  </div>
                </div>
                <section className="demo-inspector" aria-live="polite">
                  <span className="demo-small-label">FILE CONTEXT</span>
                  <h2>{selectedFile.path.split("/").pop()}</h2>
                  <code>{selectedFile.path}</code>
                  <p>{selectedFile.summary}</p>
                  <h3>
                    Imports <span>{connections.imports.length}</span>
                  </h3>
                  <ConnectionList
                    paths={connections.imports}
                    onSelect={setSelectedPath}
                    empty="No internal imports in this sample."
                  />
                  <h3>
                    Used by <span>{connections.usedBy.length}</span>
                  </h3>
                  <ConnectionList
                    paths={connections.usedBy}
                    onSelect={setSelectedPath}
                    empty="No incoming imports in this sample."
                  />
                  <button
                    type="button"
                    className="demo-button"
                    onClick={() => openFile(selectedFile.path)}
                  >
                    Read the source
                    <ArrowRight size={15} />
                  </button>
                </section>
              </div>
            )}
            {activeTab === "files" && (
              <div className="demo-source-layout">
                <section className="demo-file-browser">
                  <label className="demo-file-search">
                    <Search size={17} />
                    <span className="sr-only">Search source files</span>
                    <input
                      value={query}
                      type="search"
                      placeholder="Search files or descriptions…"
                      onChange={(event) => setQuery(event.target.value)}
                    />
                    {query && (
                      <button
                        type="button"
                        onClick={() => setQuery("")}
                        aria-label="Clear file search"
                      >
                        <X size={15} />
                      </button>
                    )}
                  </label>
                  <p className="demo-file-count" role="status">
                    {filteredFiles.length} of {project.files.length} files
                  </p>
                  <div className="demo-file-results">
                    {filteredFiles.map((file) => (
                      <button
                        type="button"
                        key={file.path}
                        aria-pressed={file.path === selectedPath}
                        onClick={() => setSelectedPath(file.path)}
                      >
                        <FileCode2 size={16} />
                        <span>
                          {file.path.split("/").pop()}
                          <small>{file.path}</small>
                        </span>
                        <ChevronRight size={14} />
                      </button>
                    ))}
                    {!filteredFiles.length && (
                      <div className="demo-no-results">
                        <Search size={25} />
                        <strong>No matching files</strong>
                        <p>Try a filename, layer, or a word like “database”.</p>
                        <button type="button" onClick={() => setQuery("")}>
                          Clear search
                        </button>
                      </div>
                    )}
                  </div>
                </section>
                <section className="demo-source-view">
                  <div className="demo-source-title">
                    <FileCode2 size={17} />
                    <code>{selectedFile.path}</code>
                    <span>{selectedFile.layer}</span>
                  </div>
                  <div className="demo-source-summary">
                    <span className="demo-small-label">
                      WHAT THIS FILE DOES
                    </span>
                    <p>{selectedFile.summary}</p>
                  </div>
                  <div className="demo-source-code">
                    <div className="demo-code-line-numbers" aria-hidden="true">
                      {selectedFile.source.split("\n").map((_, index) => (
                        <span key={index}>{index + 1}</span>
                      ))}
                    </div>
                    <pre
                      tabIndex={0}
                      aria-label={`Sample source for ${selectedFile.path}`}
                    >
                      <code>{selectedFile.source}</code>
                    </pre>
                  </div>
                  <div className="demo-source-footer">
                    <span>Illustrative source snippet</span>
                    <button
                      type="button"
                      onClick={() => setActiveTab("architecture")}
                    >
                      See dependencies
                      <ArrowRight size={14} />
                    </button>
                  </div>
                </section>
              </div>
            )}
            {activeTab === "guide" && (
              <section className="demo-guide-card">
                <div className="demo-card-heading">
                  <div>
                    <span className="demo-small-label">YOUR READING PATH</span>
                    <h2>Build context, one file at a time.</h2>
                  </div>
                  <span className="demo-pill">
                    {completed.length} / {project.guide.length} complete
                  </span>
                </div>
                <p>
                  You can open each file in the source explorer, then check off
                  the steps as you go.
                </p>
                <progress
                  value={completed.length}
                  max={project.guide.length}
                  aria-label={`${completed.length} of ${project.guide.length} reading steps complete`}
                />
                <ol>
                  {project.guide.map((step, index) => (
                    <li
                      key={step.file}
                      className={
                        completed.includes(step.file) ? "is-complete" : ""
                      }
                    >
                      <label className="demo-guide-check">
                        <input
                          type="checkbox"
                          checked={completed.includes(step.file)}
                          aria-label={`Mark step ${index + 1} complete: ${step.title}`}
                          onChange={() =>
                            setCompleted((current) =>
                              current.includes(step.file)
                                ? current.filter((path) => path !== step.file)
                                : [...current, step.file],
                            )
                          }
                        />
                        <span>
                          {completed.includes(step.file) ? (
                            <Check size={17} />
                          ) : (
                            String(index + 1).padStart(2, "0")
                          )}
                        </span>
                      </label>
                      <div>
                        <h3>{step.title}</h3>
                        <p>{step.description}</p>
                        <button
                          type="button"
                          onClick={() => openFile(step.file)}
                        >
                          <FileCode2 size={14} />
                          {step.file}
                          <ArrowRight size={14} />
                        </button>
                      </div>
                    </li>
                  ))}
                </ol>
                <div className="demo-guide-finish" role="status">
                  {completed.length === project.guide.length ? (
                    <>
                      <CheckCircle2 size={21} />
                      <div>
                        <strong>You’ve mapped your way in.</strong>
                        <p>
                          Try the other sample project, or sign in to analyze
                          your own codebase.
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      <Route size={21} />
                      <p>
                        Your checklist stays with you while you explore this
                        sample. Switching projects or resetting the demo clears
                        it.
                      </p>
                    </>
                  )}
                </div>
              </section>
            )}
          </div>
          <footer className="demo-report-footer">
            <span>
              <span />
              Demo mode — no credits used
            </span>
            <p>
              Curated, fictional projects. No repositories are cloned or
              changed.
            </p>
          </footer>
        </main>
      </div>
    </div>
  );
}

function ConnectionList({
  paths,
  onSelect,
  empty,
}: {
  paths: string[];
  onSelect: (path: string) => void;
  empty: string;
}) {
  return paths.length ? (
    <ul className="demo-connection-list">
      {paths.map((path) => (
        <li key={path}>
          <button type="button" onClick={() => onSelect(path)}>
            <FileCode2 size={13} />
            <span>{path}</span>
            <ChevronRight size={13} />
          </button>
        </li>
      ))}
    </ul>
  ) : (
    <p className="demo-empty-connections">{empty}</p>
  );
}

function DependencyMap({
  project,
  selectedPath,
  onSelect,
}: {
  project: DemoProject;
  selectedPath: string;
  onSelect: (path: string) => void;
}) {
  const related = new Set(
    project.connections
      .filter(
        (edge) => edge.source === selectedPath || edge.target === selectedPath,
      )
      .flatMap((edge) => [edge.source, edge.target]),
  );
  return (
    <div className="demo-dependency-canvas">
      <svg viewBox="0 0 760 390" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <marker
            id="demo-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M0 0L10 5L0 10Z" fill="#aeb6a1" />
          </marker>
          <marker
            id="demo-arrow-active"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M0 0L10 5L0 10Z" fill="#536845" />
          </marker>
        </defs>
        {project.connections.map((edge) => {
          const source = project.files.find(
            (file) => file.path === edge.source,
          )!;
          const target = project.files.find(
            (file) => file.path === edge.target,
          )!;
          const active =
            edge.source === selectedPath || edge.target === selectedPath;
          const startX = source.x * 7.6;
          const startY = source.y * 3.9;
          const endX = target.x * 7.6;
          const endY = target.y * 3.9;
          const distance = Math.hypot(endX - startX, endY - startY);
          const offset = Math.min(64, distance / 3);
          const toX = endX - ((endX - startX) / distance) * offset;
          const toY = endY - ((endY - startY) / distance) * offset;
          return (
            <path
              key={`${edge.source}-${edge.target}`}
              d={`M${startX},${startY} L${toX},${toY}`}
              stroke={active ? "#536845" : "#c8cebf"}
              strokeWidth={active ? 2 : 1.2}
              opacity={active ? 1 : 0.7}
              markerEnd={`url(#${active ? "demo-arrow-active" : "demo-arrow"})`}
            />
          );
        })}
      </svg>
      {project.files.map((file) => (
        <button
          type="button"
          key={file.path}
          className={`demo-graph-node ${related.has(file.path) ? "is-related" : ""}`}
          style={{ left: `${file.x}%`, top: `${file.y}%` }}
          aria-pressed={file.path === selectedPath}
          aria-label={`Inspect ${file.path}`}
          onClick={() => onSelect(file.path)}
        >
          <FileCode2 size={16} />
          <strong>{file.path.split("/").pop()}</strong>
          <small>{file.layer}</small>
        </button>
      ))}
    </div>
  );
}
