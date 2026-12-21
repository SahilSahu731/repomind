import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandList, Dialog, DropdownMenu, Tabs, tokens, truncatePath, parseTheme } from "./index";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const render = (el: React.ReactNode) => act(() => root.render(el));
const key = (el: Element, k: string) => act(() => el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })));

describe("tokens", () => {
  it("tokens.css carries the framed-dark terracotta palette for both themes", () => {
    const css = readFileSync(join(process.cwd(), "src/tokens.css"), "utf8");
    expect(css).toContain("--rm-bg: #FFFFFF");
    expect(css).toContain(":root[data-theme=\"dark\"]");
    expect(css).toContain("--rm-bg: #111110");
    expect(css).toContain("--rm-accent: #C96442");
    // App pages (the map) default to dark unless light was chosen.
    expect(css).toContain(':root:not([data-theme="light"]) .rm-dark-default');
    expect(css).toContain("prefers-color-scheme: dark");
    expect(tokens.groupCount).toBe(8);
  });

  it("parses theme cookies safely", () => {
    expect(parseTheme("dark")).toBe("dark");
    expect(parseTheme("bogus")).toBe("system");
    expect(parseTheme(undefined)).toBe("system");
  });

  it("middle-truncates long paths", () => {
    expect(truncatePath("src/a/b/c/d/session.ts", 16)).toBe("src/…/session.ts");
    expect(truncatePath("short.ts")).toBe("short.ts");
  });
});

describe("Tabs keyboard", () => {
  function Harness() {
    const [v, setV] = useState<"a" | "b" | "c">("a");
    return <Tabs label="Lens" value={v} onChange={setV} tabs={[{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }]} />;
  }
  it("arrows, Home and End move the selection and focus", () => {
    render(<Harness />);
    const tabs = () => [...host.querySelectorAll('[role="tab"]')];
    key(tabs()[0]!, "ArrowRight");
    expect(tabs()[1]!.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs()[1]);
    key(tabs()[1]!, "End");
    expect(tabs()[2]!.getAttribute("aria-selected")).toBe("true");
    key(tabs()[2]!, "ArrowRight");
    expect(tabs()[0]!.getAttribute("aria-selected")).toBe("true");
    expect(tabs().filter((t) => t.getAttribute("tabindex") === "0")).toHaveLength(1);
  });
});

describe("DropdownMenu keyboard", () => {
  it("moves between items with arrows and runs one with click", () => {
    const pick = vi.fn();
    render(
      <DropdownMenu
        label="Account"
        trigger="Menu"
        items={[
          { id: "a", label: "Settings", onSelect: pick },
          { id: "b", label: "Sign out", onSelect: () => {} },
        ]}
      />,
    );
    // jsdom has no Popover API rendering, so a closed popover's items can't take focus: open it by hand.
    host.querySelector('[role="menu"]')!.removeAttribute("popover");
    const items = [...host.querySelectorAll('[role="menuitem"]')] as HTMLButtonElement[];
    items[0]!.focus();
    key(items[0]!, "ArrowDown");
    expect(document.activeElement).toBe(items[1]);
    key(items[1]!, "ArrowDown");
    expect(document.activeElement).toBe(items[0]);
    key(items[0]!, "End");
    expect(document.activeElement).toBe(items[1]);
    act(() => items[0]!.click());
    expect(pick).toHaveBeenCalledOnce();
    expect(host.querySelector('[aria-haspopup="menu"]')?.getAttribute("aria-label")).toBe("Account");
  });
});

describe("CommandList keyboard", () => {
  it("filters, moves with arrows, runs with Enter", () => {
    const runs: string[] = [];
    const cmd = (id: string) => ({ id, label: id, run: () => runs.push(id) });
    render(<CommandList commands={[cmd("src/index.ts"), cmd("src/auth.ts"), cmd("Fit to screen")]} />);
    const input = host.querySelector("input")!;
    key(input, "ArrowDown");
    key(input, "Enter");
    expect(runs).toEqual(["src/auth.ts"]);
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(input, "fit");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(host.querySelectorAll('[role="option"]')).toHaveLength(1);
    key(input, "Enter");
    expect(runs).toEqual(["src/auth.ts", "Fit to screen"]);
  });
});

describe("Dialog", () => {
  it("opens as a modal and reports close", () => {
    const showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    });
    HTMLDialogElement.prototype.showModal = showModal;
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    };
    const onClose = vi.fn();
    render(
      <Dialog open onClose={onClose} title="Delete account">
        Body
      </Dialog>,
    );
    expect(showModal).toHaveBeenCalled();
    const dialog = host.querySelector("dialog")!;
    expect(dialog.getAttribute("aria-labelledby")).toBe(dialog.querySelector("h2")!.id);
    act(() => dialog.close());
    expect(onClose).toHaveBeenCalled();
  });
});
