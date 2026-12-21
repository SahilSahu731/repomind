import { readFileSync } from "node:fs";
import path from "node:path";
import picomatch from "picomatch";
import { parse as parseYaml } from "yaml";
import type { AnalysisConfig } from "../config/loadConfig";
import type { DiagnosticCode, Workspace } from "../graph/types";
import { basename, compareBytes, dirname, isInside, joinPath } from "../paths";
import { parseJsonc } from "./jsonc";
import { TsconfigTable } from "./tsconfig";

export interface PackageJson {
  name?: string;
  main?: string;
  module?: string;
  source?: string;
  types?: string;
  typings?: string;
  exports?: unknown;
  imports?: unknown;
  bin?: string | Record<string, string>;
  workspaces?: string[] | { packages?: string[] };
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
}

/** A folder with a package.json that analysis treats as a unit: each workspace, plus the repo root. */
export interface Project {
  dir: string;
  pkg: PackageJson | null;
  frameworks: string[];
  /** Index into `workspaces`, when this project is a workspace. */
  workspace?: number;
}

export interface ProjectContext {
  root: string;
  fileSet: ReadonlySet<string>;
  dirs: ReadonlySet<string>;
  packageJsons: ReadonlyMap<string, PackageJson>;
  /** Sorted by dir. */
  workspaces: Workspace[];
  workspaceByName: ReadonlyMap<string, { dir: string; pkg: PackageJson; index: number }>;
  /** Sorted by dir, deepest first, for `projectOf`. */
  projects: Project[];
  tsconfigs: TsconfigTable;
  analysis: AnalysisConfig;
  frameworks: string[];
  diagnostics: Array<{ code: DiagnosticCode; path: string; detail?: string }>;
  projectOf(file: string): Project;
  readText(file: string): string | undefined;
  /** Every repo-relative path `readText` was asked for so far, present or not (RM-1802: a change to any of them invalidates this context). */
  readPaths(): string[];
}

const FRAMEWORKS: Array<[RegExp, string]> = [
  [/^next$/, "next"],
  [/^vite$/, "vite"],
  [/^react(-dom)?$/, "react"],
  [/^(react-router|@remix-run\/.+)$/, "react-router"],
  [/^astro$/, "astro"],
  [/^expo(-router)?$/, "expo"],
  [/^express$/, "express"],
  [/^fastify$/, "fastify"],
  [/^hono$/, "hono"],
  [/^@nestjs\/core$/, "core"],
  [/^vue$/, "vue"],
  [/^svelte$/, "svelte"],
];

/** Framework ids from a package's dependencies (05 §3.4). */
export function detectFrameworks(pkg: PackageJson | null): string[] {
  if (!pkg) return [];
  const found = new Set<string>();
  for (const deps of [pkg.dependencies, pkg.devDependencies, pkg.peerDependencies]) {
    if (!deps || typeof deps !== "object") continue;
    for (const name of Object.keys(deps)) {
      for (const [pattern, id] of FRAMEWORKS)
        if (pattern.test(name)) found.add(id === "core" ? "nestjs" : id);
    }
  }
  return [...found].sort(compareBytes);
}

export interface BuildContextInput {
  root: string;
  files: readonly string[];
  dirs: ReadonlySet<string>;
  analysis: AnalysisConfig;
}

/** Finds package.json files, workspaces, tsconfigs, and frameworks (05 §3.4). */
export function buildProjectContext(input: BuildContextInput): ProjectContext {
  const { root } = input;
  const fileSet = new Set(input.files);
  const textCache = new Map<string, string | undefined>();
  const readText = (file: string): string | undefined => {
    if (!textCache.has(file)) {
      let text: string | undefined;
      if (fileSet.has(file)) {
        try {
          text = readFileSync(path.join(root, file), "utf8");
        } catch {
          text = undefined;
        }
      }
      textCache.set(file, text);
    }
    return textCache.get(file);
  };
  const diagnostics: ProjectContext["diagnostics"] = [];

  const packageJsons = new Map<string, PackageJson>();
  for (const file of input.files) {
    if (basename(file) !== "package.json") continue;
    const parsed = parseJsonc(readText(file) ?? "");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
      packageJsons.set(dirname(file), parsed as PackageJson);
  }

  // Workspace globs from the root package.json and pnpm-workspace.yaml.
  const rootPkg = packageJsons.get("") ?? null;
  const globs: string[] = [];
  const ws = rootPkg?.workspaces;
  if (Array.isArray(ws)) globs.push(...ws.filter((g): g is string => typeof g === "string"));
  else if (ws && Array.isArray(ws.packages))
    globs.push(...ws.packages.filter((g): g is string => typeof g === "string"));
  const pnpmYaml = readText("pnpm-workspace.yaml");
  if (pnpmYaml) {
    try {
      const doc = parseYaml(pnpmYaml) as { packages?: unknown } | null;
      if (doc && Array.isArray(doc.packages))
        globs.push(...doc.packages.filter((g): g is string => typeof g === "string"));
    } catch {
      // An invalid pnpm-workspace.yaml just contributes no workspaces.
    }
  }
  const positive = globs
    .filter((g) => !g.startsWith("!"))
    .map((g) => g.replace(/^\.\//, "").replace(/\/$/, ""));
  const negative = globs
    .filter((g) => g.startsWith("!"))
    .map((g) => g.slice(1).replace(/^\.\//, "").replace(/\/$/, ""));
  const isWorkspaceDir = positive.length > 0 ? picomatch(positive, { ignore: negative }) : () => false;

  const workspaces: Workspace[] = [];
  for (const [dir, pkg] of [...packageJsons].sort(([a], [b]) => compareBytes(a, b))) {
    if (dir === "" || typeof pkg.name !== "string" || pkg.name === "") continue;
    if (isWorkspaceDir(dir)) workspaces.push({ name: pkg.name, dir });
  }
  const workspaceByName = new Map<string, { dir: string; pkg: PackageJson; index: number }>();
  workspaces.forEach((w, index) => {
    if (!workspaceByName.has(w.name))
      workspaceByName.set(w.name, { dir: w.dir, pkg: packageJsons.get(w.dir)!, index });
  });

  const projects: Project[] = [{ dir: "", pkg: rootPkg, frameworks: detectFrameworks(rootPkg) }];
  workspaces.forEach((w, index) => {
    const pkg = packageJsons.get(w.dir) ?? null;
    projects.push({ dir: w.dir, pkg, frameworks: detectFrameworks(pkg), workspace: index });
  });
  projects.sort((a, b) => b.dir.length - a.dir.length || compareBytes(a.dir, b.dir));
  const projectCache = new Map<string, Project>();
  const projectOf = (file: string): Project => {
    const dir = dirname(file);
    let hit = projectCache.get(dir);
    if (!hit) {
      hit = projects.find((p) => isInside(file, p.dir)) ?? projects[projects.length - 1]!;
      projectCache.set(dir, hit);
    }
    return hit;
  };

  const configPaths = input.files.filter(
    (f) => /^tsconfig.*\.json$/.test(basename(f)) || basename(f) === "jsconfig.json",
  );
  const tsconfigs = new TsconfigTable({
    configPaths,
    fileExists: (p) => fileSet.has(p),
    readText,
    resolvePackageFile: (specifier) => {
      const parts = specifier.split("/");
      const nameLength = specifier.startsWith("@") ? 2 : 1;
      const name = parts.slice(0, nameLength).join("/");
      const sub = parts.slice(nameLength).join("/");
      const target = workspaceByName.get(name);
      if (!target) return undefined;
      const base = joinPath(target.dir, sub);
      for (const candidate of sub === ""
        ? [joinPath(base, "tsconfig.json")]
        : [base, `${base}.json`, joinPath(base, "tsconfig.json")]) {
        if (fileSet.has(candidate)) return candidate;
      }
      return undefined;
    },
    onExtendsMissing: (configPath, target) =>
      diagnostics.push({ code: "TSCONFIG_EXTENDS_MISSING", path: configPath, detail: target }),
  });

  const frameworks = [...new Set(projects.flatMap((p) => p.frameworks))].sort(compareBytes);
  return {
    root,
    fileSet,
    dirs: input.dirs,
    packageJsons,
    workspaces,
    workspaceByName,
    projects,
    tsconfigs,
    analysis: input.analysis,
    frameworks,
    diagnostics,
    projectOf,
    readText,
    readPaths: () => [...textCache.keys()],
  };
}
