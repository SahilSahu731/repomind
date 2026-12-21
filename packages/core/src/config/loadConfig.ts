import { readFile } from "node:fs/promises";
import path from "node:path";
import { isMap, LineCounter, parseDocument } from "yaml";
import { z } from "zod";

/** The `analysis` section of `.repomind.yml` (05 §12). Rules are validated in S12. */
export const analysisConfigSchema = z
  .object({
    exclude: z.array(z.string().min(1)).optional(),
    aliases: z.record(z.string().min(1), z.string()).optional(),
    entryPoints: z.array(z.string().min(1)).optional(),
  })
  .strict();

export type AnalysisConfig = z.infer<typeof analysisConfigSchema>;

export interface RepoMindConfig {
  version?: 1;
  analysis?: AnalysisConfig;
  /** Other sections (layers, rules, options) are kept as-is until S12 validates them. */
  [section: string]: unknown;
}

export interface ConfigDiagnostic {
  code: "CONFIG_INVALID";
  message: string;
  /** 1-based line in `.repomind.yml`, when known. */
  line?: number;
}

export const CONFIG_FILE_NAMES = [".repomind.yml", ".repomind.yaml"] as const;

/** Parses and validates `.repomind.yml` text. Invalid parts are dropped and reported, never thrown. */
export function parseConfig(text: string): { config: RepoMindConfig; diagnostics: ConfigDiagnostic[] } {
  const diagnostics: ConfigDiagnostic[] = [];
  const lineCounter = new LineCounter();
  const doc = parseDocument(text, { lineCounter, prettyErrors: false });
  for (const error of doc.errors) {
    diagnostics.push({
      code: "CONFIG_INVALID",
      message: error.message.split("\n")[0] ?? "YAML syntax error",
      line: lineCounter.linePos(error.pos[0]).line,
    });
  }
  if (doc.errors.length > 0) return { config: {}, diagnostics };
  const value: unknown = doc.toJS();
  if (value === null || value === undefined) return { config: {}, diagnostics };
  if (typeof value !== "object" || Array.isArray(value)) {
    return {
      config: {},
      diagnostics: [{ code: "CONFIG_INVALID", message: "The config file must be a YAML mapping", line: 1 }],
    };
  }
  const config: RepoMindConfig = { ...(value as Record<string, unknown>) };
  const lineOf = (pathParts: Array<string | number>): number | undefined => {
    // For a mapping key, report the key's line; for a value, the value's.
    const parent = doc.getIn(["analysis", ...pathParts.slice(0, -1)], true) as
      { items?: Array<{ key?: { value?: unknown; range?: [number] } }> } | undefined;
    const keyNode =
      pathParts.length > 0
        ? parent?.items?.find((i) => i.key?.value === pathParts[pathParts.length - 1])?.key
        : undefined;
    const node = (keyNode ?? doc.getIn(["analysis", ...pathParts], true)) as
      { range?: [number, number, number] } | undefined;
    const fallback = isMap(doc.contents)
      ? (doc.contents.items.find((i) => (i.key as { value?: unknown })?.value === "analysis")?.key as
          { range?: [number] } | undefined)
      : undefined;
    const offset = node?.range?.[0] ?? fallback?.range?.[0];
    return offset === undefined ? undefined : lineCounter.linePos(offset).line;
  };
  if ("version" in config && config.version !== 1) {
    diagnostics.push({ code: "CONFIG_INVALID", message: "version must be 1", line: 1 });
  }
  if (config.analysis !== undefined) {
    const parsed = analysisConfigSchema.safeParse(config.analysis);
    if (parsed.success) config.analysis = parsed.data;
    else {
      delete config.analysis;
      for (const issue of parsed.error.issues) {
        const where = issue.path.map(String);
        const at = issue.code === "unrecognized_keys" ? [...issue.path, issue.keys[0]!] : issue.path;
        const line = lineOf(at as Array<string | number>);
        diagnostics.push({
          code: "CONFIG_INVALID",
          message: `analysis${where.length ? `.${where.join(".")}` : ""}: ${issue.message}`,
          ...(line !== undefined ? { line } : {}),
        });
      }
    }
  }
  return { config, diagnostics };
}

/** Reads `.repomind.yml` (or `.yaml`) from the repo root. A missing file is an empty config. */
export async function loadConfig(
  root: string,
): Promise<{ config: RepoMindConfig; diagnostics: ConfigDiagnostic[] }> {
  for (const name of CONFIG_FILE_NAMES) {
    const text = await readFile(path.join(root, name), "utf8").catch(() => undefined);
    if (text !== undefined) return parseConfig(text);
  }
  return { config: {}, diagnostics: [] };
}
