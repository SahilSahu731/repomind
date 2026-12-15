/**
 * Agent bridge (RM-1809). `repomind hooks install` writes Claude Code hooks that call
 * `repomind hook <event>`; that command opens and closes the agent's session and, after edits and
 * before the agent stops, hands back the problems its change introduced as a "fix this"
 * instruction. It talks to a running live server (`repomind live`, or the MCP server) when there
 * is one, and otherwise analyzes the repository itself. A hook never fails the agent's turn.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { findLiveServer, LiveHost, SessionStore, STATE_DIR, type HookInput, type HookResult } from "@repomind/live";
import { EXIT, UsageError, type Output } from "./output";

export const HOOK_EVENTS = ["session-start", "post-edit", "stop", "session-end"] as const;
export type HookEvent = (typeof HOOK_EVENTS)[number];

const COMMAND = "npx -y repomind hook";

/** Claude Code hook events, the tools that count as edits, and our event for each. */
const CLAUDE_HOOKS: { on: string; matcher?: string; event: HookEvent }[] = [
  { on: "SessionStart", event: "session-start" },
  { on: "PostToolUse", matcher: "Write|Edit|MultiEdit|NotebookEdit", event: "post-edit" },
  { on: "Stop", event: "stop" },
  { on: "SessionEnd", event: "session-end" },
];

type Group = { matcher?: string; hooks?: { type?: string; command?: string }[] };
const ours = (g: Group) => (g.hooks ?? []).some((h) => typeof h.command === "string" && h.command.includes("repomind hook"));

export type InstallResult = { file: string; status: "added" | "updated" | "unchanged" | "skipped" | "removed"; note: string };

/**
 * Adds (or with `remove`, takes out) RepoMind's hooks in `.claude/settings.json`, or
 * `.claude/settings.local.json` with `local`. Other settings and other hooks are kept.
 */
export function installHooks(root: string, options: { local?: boolean; dryRun?: boolean; remove?: boolean } = {}): InstallResult {
  const file = path.join(".claude", options.local ? "settings.local.json" : "settings.json");
  const full = path.join(root, file);
  let doc: Record<string, unknown> = {};
  const existed = existsSync(full);
  if (existed) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(full, "utf8"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
      doc = parsed as Record<string, unknown>;
    } catch {
      return { file, status: "skipped", note: "couldn't read it as JSON; add the hooks by hand (see repomind hooks --help)" };
    }
  }
  const before = JSON.stringify(doc);
  const hooks = (doc.hooks && typeof doc.hooks === "object" && !Array.isArray(doc.hooks) ? { ...(doc.hooks as object) } : {}) as Record<string, Group[]>;
  for (const h of CLAUDE_HOOKS) {
    const kept = (Array.isArray(hooks[h.on]) ? hooks[h.on]! : []).filter((g) => !ours(g));
    if (!options.remove)
      kept.push({ ...(h.matcher ? { matcher: h.matcher } : {}), hooks: [{ type: "command", command: `${COMMAND} ${h.event}` }] });
    if (kept.length) hooks[h.on] = kept;
    else delete hooks[h.on];
  }
  if (Object.keys(hooks).length) doc.hooks = hooks;
  else delete doc.hooks;
  if (JSON.stringify(doc) === before)
    return { file, status: "unchanged", note: options.remove ? "no RepoMind hooks to remove" : "Claude Code hooks already set up" };
  if (!options.dryRun) {
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, `${JSON.stringify(doc, null, 2)}\n`);
  }
  if (options.remove) return { file, status: "removed", note: "removed the RepoMind hooks" };
  return {
    file,
    status: existed ? "updated" : "added",
    note: "Claude Code hooks: sessions start and end with Claude, problems reported after edits and before it stops",
  };
}

export function hooksCommand(
  root: string,
  action: string | undefined,
  options: { local: boolean; dryRun: boolean },
  out: Output,
): number {
  if (action !== "install" && action !== "uninstall") throw new UsageError("usage: repomind hooks install|uninstall [dir] [--local] [--dry-run]");
  const r = installHooks(root, { local: options.local, dryRun: options.dryRun, remove: action === "uninstall" });
  const icon = { added: "+", updated: "~", unchanged: "=", skipped: "!", removed: "-" }[r.status];
  out.line(`  ${icon} ${r.file}  ${out.style("dim", r.note)}${options.dryRun ? out.style("yellow", " (dry run: nothing written)") : ""}`);
  if (action === "install" && r.status !== "skipped" && r.status !== "unchanged")
    out.line(out.style("dim", "  Restart Claude Code (or run /hooks) to load them. Keep `repomind live` or the MCP server running for instant answers."));
  return r.status === "skipped" ? EXIT.failed : EXIT.ok;
}

// ── repomind hook <event> ─────────────────────────────────────────────────────

/** The parts of a hook's stdin JSON we use (Claude Code's and Cursor's field names). */
export interface HookPayload {
  session_id?: unknown;
  conversation_id?: unknown;
  cwd?: unknown;
  workspace_roots?: unknown;
  tool_input?: { file_path?: unknown; notebook_path?: unknown } | null;
  file_path?: unknown;
  stop_hook_active?: unknown;
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

export function parsePayload(text: string): HookPayload {
  if (!text.trim()) return {};
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as HookPayload) : {};
  } catch {
    return {};
  }
}

/**
 * The repository a hook is about: the dir argument, else the agent's working folder, moved up to
 * the nearest folder with .repomind/ or .git (the agent may have cd'd into a subfolder).
 */
export function hookRoot(dir: string | undefined, p: HookPayload): string {
  if (dir) return path.resolve(dir);
  const roots = Array.isArray(p.workspace_roots) ? p.workspace_roots : [];
  const start = path.resolve(str(p.cwd) ?? str(roots[0]) ?? process.env.CLAUDE_PROJECT_DIR ?? ".");
  for (let d = start; ; d = path.dirname(d)) {
    if (existsSync(path.join(d, STATE_DIR)) || existsSync(path.join(d, ".git"))) return d;
    if (path.dirname(d) === d) return start;
  }
}

export function hookInput(event: HookEvent, agent: string, p: HookPayload): HookInput {
  const externalId = str(p.session_id) ?? str(p.conversation_id);
  const paths = [str(p.tool_input?.file_path), str(p.tool_input?.notebook_path), str(p.file_path)].filter((x): x is string => !!x);
  return {
    event,
    agent,
    ...(externalId ? { externalId } : {}),
    ...(paths.length ? { paths } : {}),
    ...(p.stop_hook_active === true ? { stopActive: true } : {}),
  };
}

/** Runs one hook against the live server, or in this process when none is running. */
export async function runHook(root: string, input: HookInput): Promise<HookResult> {
  const server = await findLiveServer(root);
  if (server) {
    const res = await fetch(`${server.url}/api/hooks`, {
      method: "POST",
      headers: { authorization: `Bearer ${server.token}`, "content-type": "application/json" },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`live server answered ${res.status}`);
    return (await res.json()) as HookResult;
  }
  // Ending a session needs no graph.
  if (input.event === "session-end") {
    if (!existsSync(path.join(root, STATE_DIR, "live.db"))) return { session: null, message: null, block: false, flags: [] };
    const store = SessionStore.open(root);
    try {
      const s = store.sessionByExternalId(input.agent, input.externalId || `${input.agent}:default`);
      return { session: s && s.endedAt === null ? store.endSession(s.id) : s, message: null, block: false, flags: [] };
    } finally {
      store.close();
    }
  }
  const host = await LiveHost.start({ root, watch: false });
  try {
    return await host.hook(input);
  } finally {
    await host.close();
  }
}

/** What the agent reads on stdout, in its own hook protocol. */
export function hookOutput(agent: string, event: HookEvent, r: HookResult): string | null {
  if (!r.message) return null;
  if (agent === "claude-code") {
    if (event === "stop") return r.block ? JSON.stringify({ decision: "block", reason: r.message }) : null;
    if (event === "post-edit")
      return JSON.stringify({ decision: "block", reason: r.message });
    return null;
  }
  if (agent === "cursor" && event === "stop" && r.block) return JSON.stringify({ followup_message: r.message });
  return null;
}

export async function hookCommand(
  event: string | undefined,
  dir: string | undefined,
  options: { agent: string },
  stdin: () => Promise<string>,
  out: Output,
): Promise<number> {
  if (!(HOOK_EVENTS as readonly string[]).includes(event ?? ""))
    throw new UsageError(`usage: repomind hook <${HOOK_EVENTS.join("|")}> [dir] [--agent <name>]`);
  const e = event as HookEvent;
  try {
    const payload = parsePayload(await stdin());
    const root = hookRoot(dir, payload);
    const result = await runHook(root, hookInput(e, options.agent, payload));
    const text = hookOutput(options.agent, e, result);
    if (text) out.line(text);
  } catch (error) {
    // Never break the agent's turn over RepoMind: say why on stderr and carry on.
    out.note(`repomind hook ${e}: ${(error as Error).message}`);
  }
  return EXIT.ok;
}

/** All of stdin as text (empty when it's a terminal). */
export async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return "";
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}
