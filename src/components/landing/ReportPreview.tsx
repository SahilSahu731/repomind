"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowDown,
  ArrowRight,
  Check,
  ChevronRight,
  FileCode2,
  Folder,
  GitBranch,
  Github,
  Layers3,
  Route,
} from "lucide-react";

const tabs = [
  { id: "architecture", label: "Architecture", icon: Layers3 },
  { id: "dependencies", label: "Dependencies", icon: GitBranch },
  { id: "guide", label: "Start guide", icon: Route },
] as const;
type TabId = (typeof tabs)[number]["id"];

const modules = [
  {
    id: "routes",
    name: "Application",
    path: "src/app/",
    role: "Where requests become experiences.",
    description:
      "Pages, layouts, and API routes form the entry layer. Start here to understand how a request reaches the rest of the application.",
    color: "clay",
    files: ["app/layout.tsx", "app/page.tsx", "app/api/orders/route.ts"],
  },
  {
    id: "auth",
    name: "Authentication",
    path: "src/lib/auth/",
    role: "The boundary around identity.",
    description:
      "Session helpers and access checks connect protected routes to the current user. Review this boundary when a change depends on permissions.",
    color: "sage",
    files: ["lib/auth/session.ts", "lib/auth/permissions.ts"],
  },
  {
    id: "catalog",
    name: "Core services",
    path: "src/services/",
    role: "The work behind each request.",
    description:
      "Catalog and order services organize the business logic. They connect application routes to data access while keeping responsibilities separate.",
    color: "sand",
    files: [
      "services/catalog.ts",
      "services/orders.ts",
      "services/checkout.ts",
    ],
  },
  {
    id: "database",
    name: "Data access",
    path: "src/lib/db/",
    role: "Where the application meets its data.",
    description:
      "Database queries and models sit behind a shared data layer. Follow these relationships to understand where state is read and written.",
    color: "stone",
    files: ["lib/db/client.ts", "lib/db/queries.ts", "lib/db/schema.ts"],
  },
] as const;

export function ReportPreview() {
  const searchParams = useSearchParams();
  const query = searchParams.get("preview");
  const queryTab: TabId =
    tabs.find((tab) => tab.id === query)?.id ?? "architecture";
  const [selection, setSelection] = useState<{
    query: string | null;
    tab: TabId;
  }>({ query, tab: queryTab });
  const activeTab = selection.query === query ? selection.tab : queryTab;
  const [activeModule, setActiveModule] =
    useState<(typeof modules)[number]["id"]>("routes");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const selectedModule =
    modules.find((module) => module.id === activeModule) ?? modules[0];

  function onTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    let next = index;
    if (event.key === "ArrowRight" || event.key === "ArrowDown")
      next = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp")
      next = (index + tabs.length - 1) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    setSelection({ query, tab: tabs[next].id });
    tabRefs.current[next]?.focus();
  }

  return (
    <div className="report-preview">
      <div className="report-window-bar">
        <div className="window-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <span className="editorial-mono">A LITTLE LOOK INSIDE REPOMIND</span>
        <span className="sample-badge">Interactive sample</span>
      </div>
      <div className="report-preview-body">
        <aside className="report-preview-sidebar">
          <div className="sample-repo">
            <Github size={19} />
            <span>
              example / <strong>storefront</strong>
            </span>
          </div>
          <p className="sample-branch">
            <GitBranch size={13} /> main <span>Illustrative report</span>
          </p>
          <div
            className="report-tab-list"
            role="tablist"
            aria-label="Sample report sections"
          >
            {tabs.map((tab, index) => (
              <button
                key={tab.id}
                ref={(node) => {
                  tabRefs.current[index] = node;
                }}
                type="button"
                role="tab"
                id={`preview-tab-${tab.id}`}
                aria-controls={`preview-panel-${tab.id}`}
                aria-selected={activeTab === tab.id}
                tabIndex={activeTab === tab.id ? 0 : -1}
                onClick={() => setSelection({ query, tab: tab.id })}
                onKeyDown={(event) => onTabKeyDown(event, index)}
              >
                <tab.icon size={16} />
                <span>{tab.label}</span>
                <ChevronRight size={14} />
              </button>
            ))}
          </div>
          <div className="sample-stack">
            <p className="editorial-mono">DETECTED STACK</p>
            <span>
              <i className="stack-dot" /> TypeScript
            </span>
            <span>Next.js</span>
            <span>PostgreSQL</span>
          </div>
          <p className="sample-sidebar-note">
            <ShieldIcon /> Repository signals.
            <br />A clearer picture.
          </p>
        </aside>
        <div className="report-preview-content">
          <div
            role="tabpanel"
            id="preview-panel-architecture"
            aria-labelledby="preview-tab-architecture"
            hidden={activeTab !== "architecture"}
            tabIndex={0}
          >
            <div className="preview-section-heading">
              <div>
                <p className="editorial-mono">01 / THE BIG PICTURE</p>
                <h3>A place for everything.</h3>
              </div>
              <span className="report-status">
                <Check size={12} /> Mapped
              </span>
            </div>
            <p className="preview-description">
              Four layers. One connected system. Select a layer to look a little
              closer.
            </p>
            <div className="architecture-explorer">
              <div className="architecture-layers">
                {modules.map((module, index) => (
                  <button
                    key={module.id}
                    type="button"
                    aria-pressed={activeModule === module.id}
                    className={`architecture-layer layer-${module.color}`}
                    onClick={() => setActiveModule(module.id)}
                  >
                    <span className="editorial-mono">0{index + 1}</span>
                    <Folder size={17} />
                    <span>
                      {module.name}
                      <small>{module.path}</small>
                    </span>
                    <ArrowRight size={16} />
                  </button>
                ))}
              </div>
              <div className="module-detail" aria-live="polite">
                <span
                  className={`module-detail-marker layer-${selectedModule.color}`}
                />
                <p className="editorial-mono">{selectedModule.path}</p>
                <h4>{selectedModule.role}</h4>
                <p>{selectedModule.description}</p>
                <div className="sample-file-list">
                  {selectedModule.files.map((file) => (
                    <span key={file}>
                      <FileCode2 size={13} />
                      {file}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
          <div
            role="tabpanel"
            id="preview-panel-dependencies"
            aria-labelledby="preview-tab-dependencies"
            hidden={activeTab !== "dependencies"}
            tabIndex={0}
          >
            <div className="preview-section-heading">
              <div>
                <p className="editorial-mono">02 / FOLLOW THE THREAD</p>
                <h3>Nothing works in isolation.</h3>
              </div>
              <GitBranch size={20} />
            </div>
            <p className="preview-description">
              Explore a simplified import graph. Select a module to understand
              its role.
            </p>
            <div className="sample-dependency-graph">
              <svg
                viewBox="0 0 600 240"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <g fill="none" stroke="#a5a692" strokeWidth="1.3">
                  <path d="M105 120C170 120 160 45 294 45M105 120H294M105 120C180 120 174 198 294 198M294 45C400 45 400 120 495 120M294 120H495M294 198C400 198 400 120 495 120" />
                </g>
              </svg>
              {[
                { id: "routes", label: "app / routes", x: "17.5%", y: "50%" },
                { id: "auth", label: "auth / session", x: "49%", y: "19%" },
                {
                  id: "catalog",
                  label: "services / core",
                  x: "49%",
                  y: "82.5%",
                },
                { id: "database", label: "db / queries", x: "82.5%", y: "50%" },
              ].map((node) => (
                <button
                  key={node.id}
                  className="sample-graph-node"
                  style={{ left: node.x, top: node.y }}
                  type="button"
                  aria-pressed={activeModule === node.id}
                  onClick={() =>
                    setActiveModule(node.id as typeof activeModule)
                  }
                >
                  <FileCode2 size={17} />
                  <span>{node.label}</span>
                </button>
              ))}
            </div>
            <div className="dependency-detail" aria-live="polite">
              <span className="editorial-mono">{selectedModule.path}</span>
              <p>{selectedModule.description}</p>
            </div>
          </div>
          <div
            role="tabpanel"
            id="preview-panel-guide"
            aria-labelledby="preview-tab-guide"
            hidden={activeTab !== "guide"}
            tabIndex={0}
          >
            <div className="preview-section-heading">
              <div>
                <p className="editorial-mono">03 / YOUR WAY IN</p>
                <h3>Start here. Build from there.</h3>
              </div>
              <Route size={20} />
            </div>
            <p className="preview-description">
              An ordered route through the example project. Open a step to see
              why it matters.
            </p>
            <ol className="sample-guide">
              {[
                [
                  "Read the project’s own introduction.",
                  "README.md",
                  "Understand the purpose, setup requirements, and conventions the maintainers have documented before following the code.",
                ],
                [
                  "Find where the application begins.",
                  "src/app/layout.tsx",
                  "The root layout ties the application together. Follow its providers and shared structure to see what every page depends on.",
                ],
                [
                  "Follow a request through the system.",
                  "src/app/api/orders/route.ts",
                  "Trace a route into the order service and then into data access. This connects the architecture map to a concrete application flow.",
                ],
                [
                  "Check the boundaries before a change.",
                  "src/lib/auth/permissions.ts",
                  "Review permission checks and related tests before changing protected behavior. Use the dependency map to identify neighboring modules.",
                ],
              ].map(([title, file, body], index) => (
                <li key={file}>
                  <span className="guide-step-number">0{index + 1}</span>
                  <details open={index === 0}>
                    <summary>
                      <span>
                        {title}
                        <small>{file}</small>
                      </span>
                      <ChevronRight size={15} />
                    </summary>
                    <p>{body}</p>
                  </details>
                </li>
              ))}
            </ol>
          </div>
          <div className="preview-bottom-note">
            <span>
              <span className="preview-status-dot" /> Explore the tabs. Get the
              bigger picture.
            </span>
            <ArrowDown size={14} />
          </div>
        </div>
      </div>
      <p className="sample-disclaimer">
        An illustrative repository and report. Actual output depends on the
        repository and supported languages.
      </p>
    </div>
  );
}

function ShieldIcon() {
  return (
    <svg
      width="22"
      height="25"
      viewBox="0 0 22 25"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M11 2L20 5V12C20 18 11 23 11 23C11 23 2 18 2 12V5L11 2Z"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <path d="M7 12L10 15L15 9" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}
