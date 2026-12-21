"use client";

import { useMemo, useRef, useState } from "react";
import { fileFacts, type GraphModel } from "./model";

/**
 * Outline view (RM-0613): an accessible tree of folders and files with counts. A file expands to
 * show its imports and imported-by. Selection is shared with the map.
 */

interface Folder {
  path: string;
  name: string;
  folders: Folder[];
  files: number[];
  total: number;
}

function buildTree(model: GraphModel, visible: (file: number) => boolean): Folder {
  const root: Folder = { path: "", name: "", folders: [], files: [], total: 0 };
  const byPath = new Map<string, Folder>([["", root]]);
  const folder = (path: string): Folder => {
    let f = byPath.get(path);
    if (f) return f;
    const i = path.lastIndexOf("/");
    const parent = folder(i < 0 ? "" : path.slice(0, i));
    f = { path, name: path.slice(i + 1), folders: [], files: [], total: 0 };
    parent.folders.push(f);
    byPath.set(path, f);
    return f;
  };
  model.paths.forEach((p, i) => {
    if (!visible(i)) return;
    const d = p.lastIndexOf("/");
    folder(d < 0 ? "" : p.slice(0, d)).files.push(i);
  });
  const count = (f: Folder): number => (f.total = f.files.length + f.folders.reduce((s, c) => s + count(c), 0));
  count(root);
  const sort = (f: Folder) => {
    f.folders.sort((a, b) => (a.name < b.name ? -1 : 1));
    f.folders.forEach(sort);
  };
  sort(root);
  return root;
}

interface Row {
  key: string;
  level: number;
  label: string;
  kind: "folder" | "file" | "rel";
  path: string;
  open?: boolean;
  count?: number;
  parentKey: string | null;
}

export function Outline({
  model,
  isHidden,
  selected,
  onSelect,
}: {
  model: GraphModel;
  isHidden: (file: number) => boolean;
  selected: string | null;
  onSelect: (path: string) => void;
}) {
  const tree = useMemo(() => buildTree(model, (i) => !isHidden(i)), [model, isHidden]);
  const [open, setOpen] = useState<Set<string>>(() => new Set(tree.folders.length === 1 ? [`d:${tree.folders[0]!.path}`] : []));
  const [active, setActive] = useState<string | null>(null);
  const ref = useRef<HTMLUListElement>(null);

  const rows = useMemo(() => {
    const out: Row[] = [];
    const walk = (f: Folder, level: number, parentKey: string | null) => {
      for (const c of f.folders) {
        const key = `d:${c.path}`;
        const isOpen = open.has(key);
        out.push({ key, level, label: c.name, kind: "folder", path: c.path, open: isOpen, count: c.total, parentKey });
        if (isOpen) walk(c, level + 1, key);
      }
      for (const i of f.files) {
        const path = model.paths[i]!;
        const key = `f:${path}`;
        const isOpen = open.has(key);
        out.push({ key, level, label: path.slice(path.lastIndexOf("/") + 1), kind: "file", path, open: isOpen, parentKey });
        if (isOpen) {
          const facts = fileFacts(model, i);
          for (const [dir, list] of [
            ["imports", facts.imports],
            ["imported by", facts.importedBy],
          ] as const) {
            for (const t of list) {
              const p = model.paths[t]!;
              out.push({ key: `${key}>${dir}:${p}`, level: level + 1, label: `${dir}: ${p}`, kind: "rel", path: p, parentKey: key });
            }
          }
        }
      }
    };
    walk(tree, 1, null);
    return out;
  }, [tree, open, model]);

  const focusKey = active && rows.some((r) => r.key === active) ? active : (rows[0]?.key ?? null);
  const toggle = (key: string, value?: boolean) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (value ?? !next.has(key)) next.add(key);
      else next.delete(key);
      return next;
    });
  const move = (key: string | null) => {
    if (!key) return;
    setActive(key);
    requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus());
  };

  return (
    <div className="rmv-outline">
      <ul ref={ref} role="tree" aria-label="Files and folders" aria-multiselectable="false">
        {rows.map((r, i) => (
          <li
            key={r.key}
            data-key={r.key}
            role="treeitem"
            aria-level={r.level}
            aria-expanded={r.kind === "rel" ? undefined : r.open}
            aria-selected={r.path === selected && r.kind !== "rel"}
            tabIndex={r.key === focusKey ? 0 : -1}
            className={`rmv-orow rmv-o-${r.kind}${r.path === selected && r.kind !== "rel" ? " rmv-osel" : ""}`}
            style={{ paddingInlineStart: 8 + (r.level - 1) * 16 }}
            onFocus={() => setActive(r.key)}
            onClick={() => {
              setActive(r.key);
              if (r.kind === "folder") toggle(r.key);
              else onSelect(r.path);
              if (r.kind === "file") toggle(r.key);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") move(rows[i + 1]?.key ?? null);
              else if (e.key === "ArrowUp") move(rows[i - 1]?.key ?? null);
              else if (e.key === "ArrowRight" && r.kind !== "rel") {
                if (!r.open) toggle(r.key, true);
                else move(rows[i + 1]?.key ?? null);
              } else if (e.key === "ArrowLeft") {
                if (r.open) toggle(r.key, false);
                else move(r.parentKey);
              } else if (e.key === "Enter" || e.key === " ") {
                if (r.kind === "folder") toggle(r.key);
                else onSelect(r.path);
              } else if (e.key === "Home") move(rows[0]?.key ?? null);
              else if (e.key === "End") move(rows[rows.length - 1]?.key ?? null);
              else return;
              e.preventDefault();
            }}
          >
            {r.kind !== "rel" && <span aria-hidden="true" className="rmv-caret">{r.open ? "▾" : "▸"}</span>}
            <span className={r.kind === "folder" ? "" : "rmv-mono"}>{r.label}</span>
            {r.count !== undefined && <span className="rmv-muted"> {r.count}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
