import type { RepoGraph } from "./types";

/**
 * Key order of every object in the format. Serializing with a fixed order
 * (and dropping `undefined`) makes output byte-identical for equal graphs
 * (05 §2 invariant 6).
 */
const KEY_ORDER: Record<string, readonly string[]> = {
  root: [
    "format",
    "version",
    "engine",
    "source",
    "summary",
    "files",
    "packages",
    "edges",
    "packageEdges",
    "workspaces",
    "entryPoints",
    "cycles",
    "diagnostics",
    "importSites",
  ],
  engine: ["name", "version", "compat"],
  source: ["kind", "owner", "repo", "githubRepoId", "commitSha", "ref", "analyzedAt"],
  summary: [
    "files",
    "sourceFiles",
    "edges",
    "packages",
    "cycles",
    "entryPoints",
    "loc",
    "languages",
    "frameworks",
    "truncated",
  ],
  file: ["path", "lang", "kind", "loc", "bytes", "workspace", "flags"],
  package: ["name", "kind"],
  workspace: ["name", "dir"],
  entryPoint: ["file", "reasons"],
  diagnostics: ["unresolved", "skipped", "totals"],
  unresolved: ["file", "specifier", "code"],
  skipped: ["path", "code"],
  importSite: ["file", "line", "column", "specifier", "flags", "to", "pkg"],
};

function ordered(
  value: Record<string, unknown>,
  keys: readonly string[],
  raw: Record<string, string> = {},
): string {
  const parts: string[] = [];
  for (const key of keys) {
    const v = value[key];
    if (v === undefined) continue;
    parts.push(`${JSON.stringify(key)}:${raw[key] ?? JSON.stringify(v)}`);
  }
  return `{${parts.join(",")}}`;
}

/** A record whose keys are sorted (languages, totals). */
function sortedRecord(value: Record<string, unknown>): string {
  return ordered(value, Object.keys(value).sort());
}

const list = <T>(items: readonly T[], one: (item: T) => string): string => `[${items.map(one).join(",")}]`;

/** Serializes a graph to compact JSON with a stable key order. */
export function serializeGraph(graph: RepoGraph): string {
  const g = graph as unknown as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of KEY_ORDER.root!) {
    const v = g[key];
    if (v === undefined) continue;
    let out: string;
    switch (key) {
      case "engine":
        out = ordered(v as Record<string, unknown>, KEY_ORDER.engine!);
        break;
      case "source":
        out = ordered(v as Record<string, unknown>, KEY_ORDER.source!);
        break;
      case "summary": {
        const s = v as Record<string, unknown>;
        out = ordered(s, KEY_ORDER.summary!, {
          languages: sortedRecord(s.languages as Record<string, unknown>),
        });
        break;
      }
      case "files":
        out = list(v as Record<string, unknown>[], (f) => ordered(f, KEY_ORDER.file!));
        break;
      case "packages":
        out = list(v as Record<string, unknown>[], (f) => ordered(f, KEY_ORDER.package!));
        break;
      case "workspaces":
        out = list(v as Record<string, unknown>[], (f) => ordered(f, KEY_ORDER.workspace!));
        break;
      case "entryPoints":
        out = list(v as Record<string, unknown>[], (f) => ordered(f, KEY_ORDER.entryPoint!));
        break;
      case "importSites":
        out = list(v as Record<string, unknown>[], (f) => ordered(f, KEY_ORDER.importSite!));
        break;
      case "diagnostics": {
        const d = v as Record<string, unknown>;
        out = `{"unresolved":${list(d.unresolved as Record<string, unknown>[], (x) => ordered(x, KEY_ORDER.unresolved!))},"skipped":${list(d.skipped as Record<string, unknown>[], (x) => ordered(x, KEY_ORDER.skipped!))},"totals":${sortedRecord(d.totals as Record<string, unknown>)}}`;
        break;
      }
      default:
        out = JSON.stringify(v);
    }
    parts.push(`${JSON.stringify(key)}:${out}`);
  }
  return `{${parts.join(",")}}`;
}
