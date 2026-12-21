"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { searchPaths } from "./search";

/** ⌘K command palette (RM-0609): fuzzy file search plus commands, fully keyboard-operable. */

export interface PaletteCommand {
  id: string;
  label: string;
  run: () => void;
}

type Item = { kind: "file"; path: string } | { kind: "cmd"; cmd: PaletteCommand };

export function Palette({
  open,
  onClose,
  paths,
  commands,
  onFile,
}: {
  open: boolean;
  onClose: () => void;
  paths: readonly string[];
  commands: PaletteCommand[];
  onFile: (path: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const restore = useRef<Element | null>(null);

  useEffect(() => {
    if (!open) return;
    restore.current = document.activeElement;
    input.current?.focus();
    return () => (restore.current as HTMLElement | null)?.focus?.();
  }, [open]);

  const items = useMemo<Item[]>(() => {
    const q = query.trim().toLowerCase();
    const cmds = commands.filter((c) => !q || c.label.toLowerCase().includes(q)).map((cmd) => ({ kind: "cmd" as const, cmd }));
    const files = searchPaths(paths, query, 50).map((h) => ({ kind: "file" as const, path: paths[h.index]! }));
    return q ? [...files, ...cmds] : cmds;
  }, [query, paths, commands]);

  if (!open) return null;
  const choose = (item: Item | undefined) => {
    if (!item) return;
    onClose();
    if (item.kind === "file") onFile(item.path);
    else item.cmd.run();
  };
  const fileCount = items.filter((i) => i.kind === "file").length;

  return (
    <div className="rmv-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="rmv-palette" role="dialog" aria-modal="true" aria-label="Search files and commands">
        <input
          ref={input}
          className="rm-input"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={items[active] ? `${listId}-${active}` : undefined}
          placeholder="Search files and commands…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(items.length - 1, a + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              choose(items[active]);
            } else if (e.key === "Escape") {
              e.preventDefault();
              onClose();
            }
          }}
        />
        <p className="sr-only" aria-live="polite">
          {query ? `${fileCount} ${fileCount === 1 ? "file" : "files"} found` : ""}
        </p>
        <ul id={listId} role="listbox" className="rmv-plist" aria-label="Results">
          {items.map((item, i) => (
            <li
              key={item.kind === "file" ? `f:${item.path}` : `c:${item.cmd.id}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? "rmv-pactive" : undefined}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(item)}
            >
              {item.kind === "file" ? <span className="rmv-mono">{item.path}</span> : <span>{item.cmd.label}</span>}
              <span className="rmv-muted">{item.kind === "file" ? "File" : "Command"}</span>
            </li>
          ))}
          {query && items.length === 0 && <li className="rmv-muted">No matches</li>}
        </ul>
      </div>
    </div>
  );
}
