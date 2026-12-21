/**
 * Accuracy benchmark (RM-0211, 05 §3.6): analyzes 20 pinned repositories and
 * compares every resolved import with the TypeScript compiler oracle
 * (`ts.resolveModuleName` with each file's tsconfig, workspace packages
 * simulated as node_modules links, everything else in node_modules stubbed).
 *
 *   pnpm bench:accuracy [--only name,name] [--update-golden] [--check-golden] [--report path] [--determinism]
 *
 * --determinism additionally analyzes every repo at concurrency 1 and 4 and
 * checks the serialized graphs are byte-identical (S02 exit criterion).
 */
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import ts from "typescript";
import { ALWAYS_IGNORED_DIRS } from "../src/discovery/discover";
import { analyze, ENGINE_COMPAT, serializeGraph, type RepoGraph } from "../src/index";
import { downloadTarball } from "../scripts/github";

const here = path.dirname(fileURLToPath(import.meta.url));
const CACHE = process.env.REPOMIND_BENCH_CACHE ?? path.join(homedir(), ".cache", "repomind-bench");
const CODE_EXT = /\.(d\.[mc]?ts|[mc]?ts|tsx|[mc]?js|jsx|json)$/;

interface BenchRepo {
  owner: string;
  repo: string;
  category: string;
  ref: string;
  sha: string;
}

export interface RepoAccuracy {
  name: string;
  category: string;
  sha: string;
  files: number;
  imports: number;
  compared: number;
  agreed: number;
  /** Imports the oracle resolved through a symlink; we never follow symlinks, so they aren't compared. */
  symlinks: number;
  agreement: number;
  disagreements: Array<{ from: string; specifier: string; ours: string | null; oracle: string }>;
  summary: Pick<
    RepoGraph["summary"],
    "files" | "sourceFiles" | "edges" | "packages" | "cycles" | "entryPoints"
  >;
  analyzeMs: number;
  /** Set with --determinism: concurrency 1 and 4 produced identical bytes. */
  deterministic?: boolean;
}

function oracleFor(root: string, graph: RepoGraph) {
  const wsDirs = new Map(graph.workspaces.map((w) => [w.name, path.join(root, w.dir)]));
  /** Maps `<anything>/node_modules/<workspace>/rest` onto the workspace folder (simulated symlink). */
  const mapPath = (p: string): string => {
    const i = p.lastIndexOf(`${path.sep}node_modules${path.sep}`);
    if (i < 0) return p;
    const rest = p.slice(i + 14).split(path.sep);
    const nameLength = rest[0]?.startsWith("@") ? 2 : 1;
    const ws = wsDirs.get(rest.slice(0, nameLength).join("/"));
    return ws ? path.join(ws, ...rest.slice(nameLength)) : p;
  };
  const host: ts.ModuleResolutionHost = {
    fileExists: (p) => ts.sys.fileExists(mapPath(p)),
    readFile: (p) => ts.sys.readFile(mapPath(p)),
    directoryExists: (p) => ts.sys.directoryExists!(mapPath(p)),
    realpath: (p) => mapPath(p),
    getCurrentDirectory: () => root,
  };
  const configCache = new Map<string, ts.CompilerOptions>();
  const fallback: ts.CompilerOptions = {
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    module: ts.ModuleKind.ESNext,
    allowJs: true,
    resolveJsonModule: true,
  };
  const optionsFor = (file: string): ts.CompilerOptions => {
    const configPath =
      ts.findConfigFile(path.dirname(file), ts.sys.fileExists) ??
      ts.findConfigFile(path.dirname(file), ts.sys.fileExists, "jsconfig.json");
    if (!configPath || !configPath.startsWith(root)) return fallback;
    let options = configCache.get(configPath);
    if (!options) {
      const json = ts.readConfigFile(configPath, ts.sys.readFile);
      const parsed = ts.parseJsonConfigFileContent(json.config ?? {}, ts.sys, path.dirname(configPath));
      options = { ...parsed.options, allowJs: true, resolveJsonModule: true, noEmit: true };
      if (options.moduleResolution === ts.ModuleResolutionKind.Classic)
        options.moduleResolution = ts.ModuleResolutionKind.Bundler;
      configCache.set(configPath, options);
    }
    return options;
  };
  return (specifier: string, fromAbs: string): string | null => {
    const resolved = ts.resolveModuleName(specifier, fromAbs, optionsFor(fromAbs), host).resolvedModule;
    if (
      !resolved ||
      (resolved.isExternalLibraryImport && !mapPath(resolved.resolvedFileName).startsWith(root))
    )
      return null;
    const abs = mapPath(resolved.resolvedFileName);
    if (!abs.startsWith(root + path.sep) || abs.includes(`${path.sep}node_modules${path.sep}`)) return null;
    const rel = path.relative(root, abs).split(path.sep).join("/");
    // We never point into always-ignored folders (dist/, build/…); those are documented differences, not compared.
    if (rel.split("/").some((seg) => ALWAYS_IGNORED_DIRS.has(seg))) return null;
    // We never follow symlinks (07 T3); TypeScript does. A policy difference, counted separately.
    if (lstatSync(abs).isSymbolicLink()) return "\0symlink";
    return CODE_EXT.test(rel) ? rel : null;
  };
}

export async function measureRepo(repo: BenchRepo, checkDeterminism = false): Promise<RepoAccuracy> {
  const name = `${repo.owner}/${repo.repo}`;
  const root = await downloadTarball(
    repo.owner,
    repo.repo,
    repo.sha,
    path.join(CACHE, `${repo.owner}__${repo.repo}__${repo.sha.slice(0, 12)}`),
  );
  const start = performance.now();
  // Tarballs only contain tracked files, so .gitignore doesn't apply (hosted behavior), but keep import sites.
  const { graph } = await analyze({
    root,
    mode: "local",
    respectGitignore: false,
    source: { owner: repo.owner, repo: repo.repo, ref: repo.ref, commitSha: repo.sha },
  });
  const analyzeMs = performance.now() - start;
  const oracle = oracleFor(root, graph);
  let compared = 0;
  let agreed = 0;
  let symlinks = 0;
  const disagreements: RepoAccuracy["disagreements"] = [];
  for (const site of graph.importSites ?? []) {
    const from = graph.files[site.file]!.path;
    const expected = oracle(site.specifier, path.join(root, from));
    if (expected === null) continue;
    if (expected === "\0symlink") {
      symlinks++;
      continue;
    }
    compared++;
    const ours = site.to === undefined ? null : graph.files[site.to]!.path;
    if (ours === expected) agreed++;
    else if (disagreements.length < 200)
      disagreements.push({ from, specifier: site.specifier, ours, oracle: expected });
  }
  let deterministic: boolean | undefined;
  if (checkDeterminism) {
    const fixed = {
      root,
      mode: "hosted" as const,
      respectGitignore: false,
      now: () => new Date(0),
      limits: { maxFiles: 500_000, maxSourceFiles: 200_000, timeoutMs: 0 },
    };
    const one = serializeGraph((await analyze({ ...fixed, concurrency: 1 })).graph);
    const many = serializeGraph((await analyze({ ...fixed, concurrency: 4 })).graph);
    deterministic = one === many;
  }
  const s = graph.summary;
  return {
    ...(deterministic !== undefined ? { deterministic } : {}),
    name,
    category: repo.category,
    sha: repo.sha,
    files: s.files,
    imports: graph.importSites?.length ?? 0,
    compared,
    agreed,
    symlinks,
    agreement: compared === 0 ? 1 : agreed / compared,
    disagreements,
    summary: {
      files: s.files,
      sourceFiles: s.sourceFiles,
      edges: s.edges,
      packages: s.packages,
      cycles: s.cycles,
      entryPoints: s.entryPoints,
    },
    analyzeMs,
  };
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      only: { type: "string" },
      "update-golden": { type: "boolean" },
      "check-golden": { type: "boolean" },
      report: { type: "string" },
      determinism: { type: "boolean" },
    },
  });
  const repos = (
    JSON.parse(readFileSync(path.join(here, "repos.json"), "utf8")) as { repos: BenchRepo[] }
  ).repos.filter(
    (r) => !values.only || values.only.split(",").some((o) => `${r.owner}/${r.repo}`.includes(o)),
  );
  mkdirSync(CACHE, { recursive: true });
  const results: RepoAccuracy[] = [];
  for (const repo of repos) {
    process.stderr.write(`→ ${repo.owner}/${repo.repo}@${repo.sha.slice(0, 7)}… `);
    const r = await measureRepo(repo, values.determinism);
    results.push(r);
    process.stderr.write(
      `${(r.agreement * 100).toFixed(2)}% of ${r.compared} (${Math.round(r.analyzeMs)} ms, ${r.files} files${r.deterministic === undefined ? "" : r.deterministic ? ", deterministic" : ", NOT DETERMINISTIC"})\n`,
    );
    if (r.deterministic === false) process.exitCode = 1;
  }
  const compared = results.reduce((s, r) => s + r.compared, 0);
  const agreed = results.reduce((s, r) => s + r.agreed, 0);
  const overall = compared === 0 ? 1 : agreed / compared;

  const reportPath = path.resolve(
    process.env.INIT_CWD ?? process.cwd(),
    values.report ?? path.join(here, "reports", "accuracy.json"),
  );
  mkdirSync(path.dirname(reportPath), { recursive: true });
  writeFileSync(
    reportPath,
    `${JSON.stringify({ engineCompat: ENGINE_COMPAT, overall, compared, agreed, repos: results }, null, 2)}\n`,
  );
  process.stdout.write(
    `\nOverall agreement: ${(overall * 100).toFixed(2)}% (${agreed}/${compared}). Report: ${reportPath}\n`,
  );

  const goldenPath = path.join(here, "golden.json");
  const golden = {
    compat: ENGINE_COMPAT,
    repos: Object.fromEntries(results.map((r) => [r.name, r.summary])),
  };
  if (values["update-golden"]) writeFileSync(goldenPath, `${JSON.stringify(golden, null, 2)}\n`);
  if (values["check-golden"] && existsSync(goldenPath)) {
    const stored = JSON.parse(readFileSync(goldenPath, "utf8")) as typeof golden;
    const changed = results.filter(
      (r) => stored.repos[r.name] && JSON.stringify(stored.repos[r.name]) !== JSON.stringify(r.summary),
    );
    if (changed.length > 0 && stored.compat === ENGINE_COMPAT) {
      process.stderr.write(
        `Golden summaries changed without an ENGINE_COMPAT bump: ${changed.map((r) => r.name).join(", ")}\n`,
      );
      process.exitCode = 1;
    }
  }
  if (overall < 0.99) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
