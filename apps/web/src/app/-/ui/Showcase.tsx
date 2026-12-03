"use client";

import { useState } from "react";
import {
  Badge,
  Banner,
  Button,
  Card,
  CommandList,
  ConfirmDialog,
  Dialog,
  DropdownMenu,
  EmptyState,
  ErrorState,
  Input,
  Kbd,
  Panel,
  Path,
  Popover,
  ProgressSteps,
  RepoUrlInput,
  Sheet,
  Skeleton,
  Stat,
  Tabs,
  ThemeToggle,
  ToastProvider,
  Tooltip,
  useToast,
} from "@repomind/ui";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ display: "grid", gap: 12, padding: "24px 0", borderTop: "1px solid var(--rm-border)" }}>
      <h2 style={{ margin: 0, font: "600 16px var(--rm-font-sans)" }}>{title}</h2>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>{children}</div>
    </section>
  );
}

function ToastDemo() {
  const toast = useToast();
  return (
    <>
      <Button onClick={() => toast("Link copied", "success")}>Success toast</Button>
      <Button onClick={() => toast("Analysis failed. Try again.", "danger")}>Error toast</Button>
    </>
  );
}

function Demo() {
  const [tab, setTab] = useState<"trace" | "cycles" | "hotspots">("trace");
  const [dialog, setDialog] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [repo, setRepo] = useState("");

  return (
    <main style={{ maxWidth: 960, margin: "0 auto", padding: "32px 24px 96px", color: "var(--rm-text)", fontFamily: "var(--rm-font-sans)" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
        <h1 style={{ margin: 0, font: "500 40px var(--rm-font-sans)", letterSpacing: "-0.04em" }}>@repomind/ui</h1>
        <ThemeToggle />
      </header>

      <Section title="Button">
        {(["primary", "secondary", "ghost", "accent", "danger"] as const).map((v) => (
          <Button key={v} variant={v}>
            {v}
          </Button>
        ))}
        <Button size="sm">Small</Button>
        <Button size="lg" variant="primary">
          Large
        </Button>
        <Button loading>Loading</Button>
        <Button disabled>Disabled</Button>
      </Section>

      <Section title="Input">
        <div style={{ width: 280 }}>
          <Input placeholder="Search files" aria-label="Search files" />
        </div>
        <div style={{ width: 280 }}>
          <Input invalid defaultValue="not a repo" aria-label="Invalid example" />
        </div>
        <div style={{ width: 420 }}>
          <RepoUrlInput onSubmit={(r) => setRepo(`${r.owner}/${r.repo}`)} />
        </div>
        {repo && <Badge tone="success">{repo}</Badge>}
      </Section>

      <Section title="Tabs">
        <Tabs
          label="Lens"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "trace", label: "Trace" },
            { id: "cycles", label: "Cycles" },
            { id: "hotspots", label: "Hotspots" },
          ]}
        />
      </Section>

      <Section title="Tooltip, Popover, Dropdown menu">
        <Tooltip content="Fit the map to the screen">
          <Button variant="ghost">Hover me</Button>
        </Tooltip>
        <Popover label="Map options" trigger="Popover">
          <p style={{ margin: 8 }}>Closes on Escape or outside click.</p>
        </Popover>
        <DropdownMenu
          label="Account"
          trigger="Menu ▾"
          items={[
            { id: "settings", label: "Settings", onSelect: () => {} },
            { id: "out", label: "Sign out", onSelect: () => {}, danger: true },
          ]}
        />
      </Section>

      <Section title="Dialog and Sheet">
        <Button onClick={() => setDialog(true)}>Open dialog</Button>
        <Button variant="danger" onClick={() => setConfirm(true)}>
          Delete account…
        </Button>
        <Button onClick={() => setSheet(true)}>Open sheet</Button>
        <Dialog open={dialog} onClose={() => setDialog(false)} title="Share this map" footer={<Button onClick={() => setDialog(false)}>Done</Button>}>
          Focus stays inside until you close it.
        </Dialog>
        <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={() => setConfirm(false)} title="Delete your account" phrase="delete my account">
          This removes your account and settings. Public maps stay.
        </ConfirmDialog>
        <Sheet open={sheet} onClose={() => setSheet(false)} title="lib/auth.ts">
          Details panel content.
        </Sheet>
      </Section>

      <Section title="Toast">
        <ToastDemo />
      </Section>

      <Section title="Badge, Kbd, Path, Stat">
        {(["neutral", "accent", "success", "warning", "danger"] as const).map((t) => (
          <Badge key={t} tone={t}>
            {t}
          </Badge>
        ))}
        <Kbd>⌘K</Kbd>
        <Path path="packages/core/src/resolve/workspace/aliases.ts" />
        <Stat value="1,284" label="Files" />
        <Stat value="3" label="Cycles" />
      </Section>

      <Section title="Card and Panel">
        <Card style={{ width: 260 }}>A plain card.</Card>
        <Card interactive style={{ width: 260 }}>
          A link card lifts on hover.
        </Card>
        <Panel style={{ height: 120 }}>Resizable panel</Panel>
      </Section>

      <Section title="Progress steps">
        <ProgressSteps
          steps={[
            { id: "clone", label: "Clone", status: "done", detail: "0.4s" },
            { id: "parse", label: "Parse", status: "running", detail: "212 / 612 files" },
            { id: "layout", label: "Lay out", status: "pending" },
            { id: "render", label: "Render", status: "failed" },
          ]}
        />
      </Section>

      <Section title="Command list">
        <div style={{ width: 420 }}>
          <CommandList
            commands={[
              { id: "f1", label: "src/index.ts", run: () => {} },
              { id: "f2", label: "src/lib/auth.ts", run: () => {} },
              { id: "c1", label: "Fit to screen", hint: "F", run: () => {} },
            ]}
          />
        </div>
      </Section>

      <Section title="Empty, Error, Skeleton, Banner">
        <EmptyState action={<Button>Clear filters</Button>}>No files match these filters.</EmptyState>
        <ErrorState title="We couldn’t finish this map." code="ANALYSIS_FAILED" action={<Button variant="primary">Try again</Button>} />
        <div style={{ display: "grid", gap: 8, width: 240 }}>
          <Skeleton width="60%" />
          <Skeleton />
          <Skeleton width="80%" height={40} />
        </div>
        <div style={{ width: "100%" }}>
          <Banner tone="info" action={<Button size="sm">View new map</Button>}>
            Showing an older map. Updating…
          </Banner>
        </div>
      </Section>
    </main>
  );
}

export function Showcase() {
  return (
    <div style={{ minHeight: "100vh", background: "var(--rm-bg)" }}>
      <ToastProvider>
        <Demo />
      </ToastProvider>
    </div>
  );
}
