/**
 * Reads a Claude Code `--output-format stream-json --verbose` transcript: one JSON object per line
 * (`system` init, `assistant` and `user` messages, a final `result`). Unknown lines are skipped.
 */
import path from "node:path";
import type { Tokens, TranscriptMetrics } from "./types";

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** The MCP tool name prefix Claude Code gives RepoMind's tools. */
const REPOMIND_PREFIX = /^mcp__repomind__/;

function tokensOf(usage: unknown): Tokens {
  const u = obj(usage) ?? {};
  const t = {
    input: num(u.input_tokens),
    output: num(u.output_tokens),
    cacheRead: num(u.cache_read_input_tokens),
    cacheWrite: num(u.cache_creation_input_tokens),
  };
  return { ...t, total: t.input + t.output + t.cacheRead + t.cacheWrite };
}

/** `root` turns absolute paths the agent read into repository-relative ones. */
export function parseTranscript(text: string, root: string): TranscriptMetrics {
  const m: TranscriptMetrics = {
    model: null,
    agentVersion: null,
    mcpServers: [],
    turns: 0,
    durationMs: null,
    costUsd: null,
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    toolCalls: {},
    filesOpened: [],
    searches: 0,
    repomindCalls: {},
    agentError: true,
    stopReason: "no-result",
  };
  const opened = new Set<string>();
  // Without a result line (killed on timeout), add up usage per assistant message; a message
  // streamed as several lines repeats its id and usage, so count each id once.
  const usageById = new Map<string, Tokens>();
  let assistantTurns = 0;
  let result: Json | null = null;

  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let ev: Json | null;
    try {
      ev = obj(JSON.parse(line));
    } catch {
      continue;
    }
    if (!ev) continue;
    if (ev.type === "system" && ev.subtype === "init") {
      m.model = str(ev.model);
      m.agentVersion = str(ev.claude_code_version);
      if (Array.isArray(ev.mcp_servers))
        m.mcpServers = ev.mcp_servers
          .map(obj)
          .filter((s): s is Json => s !== null)
          .map((s) => ({ name: str(s.name) ?? "?", status: str(s.status) ?? "?" }));
    } else if (ev.type === "assistant") {
      const msg = obj(ev.message);
      if (!msg) continue;
      const id = str(msg.id);
      if (id === null || !usageById.has(id)) assistantTurns++;
      if (id !== null) usageById.set(id, tokensOf(msg.usage));
      for (const block of Array.isArray(msg.content) ? msg.content : []) {
        const b = obj(block);
        if (b?.type !== "tool_use") continue;
        const name = str(b.name) ?? "?";
        m.toolCalls[name] = (m.toolCalls[name] ?? 0) + 1;
        const input = obj(b.input) ?? {};
        if (name === "Read") {
          const file = str(input.file_path);
          if (file) opened.add(relative(root, file));
        } else if (name === "Grep" || name === "Glob") m.searches++;
        else if (REPOMIND_PREFIX.test(name)) {
          const tool = name.replace(REPOMIND_PREFIX, "");
          m.repomindCalls[tool] = (m.repomindCalls[tool] ?? 0) + 1;
        }
      }
    } else if (ev.type === "result") result = ev;
  }

  m.filesOpened = [...opened].sort();
  if (result) {
    m.turns = num(result.num_turns) || assistantTurns;
    m.durationMs = typeof result.duration_ms === "number" ? result.duration_ms : null;
    m.costUsd = typeof result.total_cost_usd === "number" ? result.total_cost_usd : null;
    m.tokens = tokensOf(result.usage);
    m.agentError = result.is_error === true;
    m.stopReason = str(result.subtype) ?? "unknown";
  } else {
    m.turns = assistantTurns;
    for (const t of usageById.values()) {
      m.tokens.input += t.input;
      m.tokens.output += t.output;
      m.tokens.cacheRead += t.cacheRead;
      m.tokens.cacheWrite += t.cacheWrite;
      m.tokens.total += t.total;
    }
  }
  return m;
}

function relative(root: string, file: string): string {
  if (!path.isAbsolute(file)) return file.split(path.sep).join("/");
  const rel = path.relative(root, file);
  return rel.startsWith("..") ? file : rel.split(path.sep).join("/");
}
