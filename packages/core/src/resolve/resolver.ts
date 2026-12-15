import type { DiagnosticCode, PackageNode } from "../graph/types";
import { dirname, extname, isInside, joinPath, normalizePath } from "../paths";
import type { PackageJson, ProjectContext } from "../project/context";
import { NODE_BUILTIN_SUBPATHS, NODE_BUILTINS, NODE_PREFIX_ONLY } from "./builtins";

export type Resolution =
  | { kind: "file"; path: string }
  | { kind: "package"; name: string; pkgKind: PackageNode["kind"] }
  | { kind: "unresolved"; code: DiagnosticCode };

/** Extensions tried for an extensionless path, in order (05 §3.6). */
export const RESOLVE_EXTENSIONS = [
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".d.ts",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
] as const;

/** TypeScript-style extension substitution: `./a.js` may point at `a.ts` (05 §3.6). */
const EXTENSION_ALIAS: Readonly<Record<string, readonly string[]>> = {
  ".js": [".ts", ".tsx", ".d.ts", ".js", ".jsx"],
  ".jsx": [".tsx", ".jsx"],
  ".mjs": [".mts", ".d.mts", ".mjs"],
  ".cjs": [".cts", ".d.cts", ".cjs"],
};

/** Export conditions in priority order (05 §3.6). */
export const EXPORT_CONDITIONS = [
  "source",
  "development",
  "import",
  "require",
  "types",
  "default",
  "node",
  "module",
  "browser",
] as const;

const BUILD_DIRS = /^(dist|build|lib|out|esm|cjs)(\/|$)/;
const URL_PREFIX = /^(https?:|data:|npm:|jsr:)/;
const NPM_NAME = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

/** "@scope/pkg/sub" → ["@scope/pkg", "./sub"]; invalid names return null. */
export function splitPackageSpecifier(specifier: string): [name: string, subpath: string] | null {
  const parts = specifier.split("/");
  const n = specifier.startsWith("@") ? 2 : 1;
  if (parts.length < n || parts.slice(0, n).some((p) => p === "" || p === "@")) return null;
  const name = parts.slice(0, n).join("/");
  const rest = parts.slice(n).join("/");
  return [name, rest === "" ? "." : `./${rest}`];
}

/**
 * Resolves import specifiers for one analysis. Works purely over the file
 * table: there is no node_modules in a tarball, and nothing outside the root
 * is ever returned (07 T3).
 */
export class Resolver {
  private readonly cache = new Map<string, Resolution>();
  private readonly aliases: Array<[string, string]>;

  constructor(private readonly ctx: ProjectContext) {
    this.aliases = Object.entries(ctx.analysis.aliases ?? {}).sort(
      (a, b) => b[0].length - a[0].length || (a[0] < b[0] ? -1 : 1),
    );
  }

  resolve(specifier: string, fromFile: string): Resolution {
    const tsconfig = this.ctx.tsconfigs.nearest(fromFile);
    const fromDir = dirname(fromFile);
    // Cache by (fromDir, specifier, tsconfig) (05 §3.6); bare specifiers don't depend on the folder.
    // Bare specifiers depend on the folder only through self-references, which are per project.
    const local = specifier.startsWith(".") || specifier.startsWith("/") || specifier.startsWith("#");
    const key = `${local ? fromDir : this.ctx.projectOf(fromFile).dir}\0${specifier}\0${tsconfig?.path ?? ""}`;
    let hit = this.cache.get(key);
    if (!hit) {
      hit = this.resolveUncached(specifier, fromFile, tsconfig);
      this.cache.set(key, hit);
    }
    return hit;
  }

  private resolveUncached(
    spec: string,
    fromFile: string,
    tsconfig: ReturnType<ProjectContext["tsconfigs"]["nearest"]>,
  ): Resolution {
    // 1. Node built-ins.
    if (spec.startsWith("node:"))
      return { kind: "package", name: `node:${spec.slice(5).split("/")[0]}`, pkgKind: "builtin" };
    if (spec.startsWith("bun:")) return { kind: "package", name: spec, pkgKind: "builtin" };
    const bare = spec.split("/")[0]!;
    if (
      NODE_BUILTINS.has(bare) &&
      (spec === bare || NODE_BUILTIN_SUBPATHS.has(spec)) &&
      !NODE_PREFIX_ONLY.has(spec)
    ) {
      return { kind: "package", name: `node:${bare}`, pkgKind: "builtin" };
    }
    // 2. URLs and registry prefixes.
    if (URL_PREFIX.test(spec)) return { kind: "package", name: spec, pkgKind: "url" };
    // 3. Relative and root-absolute paths.
    if (spec.startsWith("./") || spec.startsWith("../") || spec === "." || spec === "..") {
      const target = normalizePath(joinPath(dirname(fromFile), spec));
      return this.fileOr(target === null ? null : this.resolveFile(target), "UNRESOLVED_RELATIVE");
    }
    if (spec.startsWith("/")) {
      const projectDir = this.ctx.projectOf(fromFile).dir;
      const target = normalizePath(joinPath(projectDir, spec.slice(1)));
      return this.fileOr(target === null ? null : this.resolveFile(target), "UNRESOLVED_RELATIVE");
    }
    // Subpath imports ("#internal") from the nearest package.json "imports"; otherwise maybe a config alias.
    if (spec.startsWith("#")) {
      const hit = this.resolveSubpathImport(spec, fromFile);
      if (hit) return hit;
    }

    // 4. tsconfig paths, then baseUrl.
    let aliasMatched = false;
    if (tsconfig) {
      for (const mapping of tsconfig.paths) {
        let star: string | null = null;
        if (mapping.wildcard) {
          if (
            spec.length >= mapping.prefix.length + mapping.suffix.length &&
            spec.startsWith(mapping.prefix) &&
            spec.endsWith(mapping.suffix)
          ) {
            star = spec.slice(mapping.prefix.length, spec.length - mapping.suffix.length);
          }
        } else if (spec === mapping.key) star = "";
        if (star === null) continue;
        aliasMatched = true;
        for (const target of mapping.targets) {
          const hit = this.resolveFile(target.replace("*", star));
          if (hit) return { kind: "file", path: hit };
        }
        break;
      }
      if (tsconfig.baseUrl !== undefined) {
        const target = normalizePath(joinPath(tsconfig.baseUrl, spec));
        const hit = target === null ? null : this.resolveFile(target);
        if (hit) return { kind: "file", path: hit };
      }
    }
    // 5. .repomind.yml analysis.aliases.
    for (const [alias, target] of this.aliases) {
      if (spec !== alias && !spec.startsWith(alias.endsWith("/") ? alias : `${alias}/`)) continue;
      aliasMatched = true;
      const rest = spec.slice(alias.length).replace(/^\//, "");
      const base = normalizePath(joinPath(target.replace(/^\.\//, ""), rest));
      const hit = base === null ? null : this.resolveFile(base);
      if (hit) return { kind: "file", path: hit };
      break;
    }
    // 6. Workspace packages.
    const split = splitPackageSpecifier(spec);
    if (split) {
      // A workspace, or a package importing itself by name (Node self-reference).
      const own = this.ctx.projectOf(fromFile);
      const ws =
        this.ctx.workspaceByName.get(split[0]) ??
        (own.pkg?.name === split[0] ? { dir: own.dir, pkg: own.pkg } : undefined);
      if (ws) {
        const hit = this.resolveWorkspace(ws.dir, ws.pkg, split[1], tsconfig?.customConditions ?? []);
        if (hit) return { kind: "file", path: hit };
        const built = this.pointsAtBuildOutput(ws.dir, ws.pkg, split[1], tsconfig?.customConditions ?? []);
        return { kind: "unresolved", code: built ? "BUILT_WORKSPACE_ENTRY" : "UNRESOLVED_WORKSPACE" };
      }
    }
    if (aliasMatched) return { kind: "unresolved", code: "UNRESOLVED_ALIAS" };
    // "@/x", "~/x", "$lib/x", "#x" without a matching alias: an alias we don't know about.
    if (/^(@\/|~|\$|#)/.test(spec)) return { kind: "unresolved", code: "UNRESOLVED_ALIAS" };
    // 7. External packages.
    if (split && NPM_NAME.test(split[0])) return { kind: "package", name: split[0], pkgKind: "npm" };
    return { kind: "package", name: split ? split[0] : spec, pkgKind: "unknown" };
  }

  private fileOr(path: string | null, code: DiagnosticCode): Resolution {
    return path ? { kind: "file", path } : { kind: "unresolved", code };
  }

  private isFile(path: string): boolean {
    return this.ctx.fileSet.has(path);
  }

  /** File, extension, alias-extension, then directory resolution over the file table. */
  resolveFile(base: string): string | null {
    if (base === "") return this.resolveDirectory("");
    const ext = extname(base);
    const alias = EXTENSION_ALIAS[ext];
    if (alias) {
      const stem = base.slice(0, -ext.length);
      for (const candidate of alias) if (this.isFile(stem + candidate)) return stem + candidate;
    } else if (this.isFile(base)) return base;
    for (const candidate of RESOLVE_EXTENSIONS) if (this.isFile(base + candidate)) return base + candidate;
    if (this.ctx.dirs.has(base)) return this.resolveDirectory(base);
    return null;
  }

  private resolveDirectory(dir: string): string | null {
    const pkg = this.ctx.packageJsons.get(dir);
    if (pkg) {
      const fromPkg = this.resolvePackageEntry(dir, pkg, ".", false);
      if (fromPkg) return fromPkg;
    }
    for (const candidate of RESOLVE_EXTENSIONS) {
      const path = joinPath(dir, `index${candidate}`);
      if (this.isFile(path)) return path;
    }
    return null;
  }

  /** Maps a workspace import to a source file (05 §3.6 resolveWorkspace). */
  resolveWorkspace(
    dir: string,
    pkg: PackageJson,
    subpath: string,
    conditions: readonly string[] = [],
  ): string | null {
    const fromPkg = this.resolvePackageEntry(dir, pkg, subpath, true, conditions);
    if (fromPkg) return fromPkg;
    if (subpath === ".") {
      for (const base of ["src/index", "index"]) {
        for (const candidate of RESOLVE_EXTENSIONS) {
          const path = joinPath(dir, base + candidate);
          if (this.isFile(path)) return path;
        }
      }
      return null;
    }
    // No exports entry: a deep import into the package folder, with build→source fallbacks.
    return this.mapToSource(dir, subpath.slice(2));
  }

  /**
   * Whether the package does declare this entry, as a file in a build folder that isn't in the
   * repository. Only the build config knows its source (tsup's `{ graph: "src/browser.ts" }`), so
   * the import can't be followed, but nothing says it's broken.
   */
  private pointsAtBuildOutput(dir: string, pkg: PackageJson, subpath: string, conditions: readonly string[]): boolean {
    let target: string | null | undefined;
    if (pkg.exports !== undefined && pkg.exports !== null) target = resolveExportsTarget(pkg.exports, subpath, conditions);
    else if (subpath === ".") target = [pkg.source, pkg.module, pkg.main, pkg.types].find((v): v is string => typeof v === "string" && v !== "");
    else target = subpath;
    if (!target) return false;
    const local = normalizePath(target.replace(/^\.\//, ""));
    if (local === null || !BUILD_DIRS.test(local)) return false;
    // A build folder that is checked in shows what exists: a missing file there is a real mistake.
    return !this.ctx.dirs.has(joinPath(dir, local.split("/")[0]!));
  }

  /** Resolves package.json `exports` (or legacy fields for "."), mapping built output to source. */
  private resolvePackageEntry(
    dir: string,
    pkg: PackageJson,
    subpath: string,
    workspace: boolean,
    conditions: readonly string[] = [],
  ): string | null {
    if (pkg.exports !== undefined && pkg.exports !== null) {
      const target = resolveExportsTarget(pkg.exports, subpath, conditions);
      if (target) return this.mapToSource(dir, target.replace(/^\.\//, ""));
      if (workspace) return null;
    }
    if (subpath !== ".") return null;
    for (const field of ["source", "module", "main", "types", "typings"] as const) {
      const value = pkg[field];
      if (typeof value !== "string" || value === "") continue;
      const hit = this.mapToSource(dir, value.replace(/^\.\//, ""));
      if (hit) return hit;
    }
    return null;
  }

  /**
   * A package target that may point at build output that isn't in the repo:
   * try it as-is, then dist|build|lib|out|esm|cjs → src, swapping .js/.d.ts for
   * .ts/.tsx (05 §3.6).
   */
  private mapToSource(dir: string, target: string): string | null {
    const full = normalizePath(joinPath(dir, target));
    if (full === null || !isInside(full, dir)) return null;
    const direct = this.resolveFile(full);
    if (direct) return direct;
    const local = full.slice(dir === "" ? 0 : dir.length + 1);
    const stem = (p: string): string => p.replace(/\.d\.[mc]?ts$/, "").replace(/\.(m|c)?js$/, "");
    const candidates: string[] = [];
    if (BUILD_DIRS.test(local)) candidates.push(local.replace(BUILD_DIRS, "src$2"));
    candidates.push(local);
    // Packages that publish build output at their root (zod: "./index.js" from src/index.ts).
    if (!BUILD_DIRS.test(local) && !local.startsWith("src/")) candidates.push(`src/${local}`);
    for (const candidate of candidates) {
      const hit = this.resolveFile(joinPath(dir, stem(candidate)));
      if (hit) return hit;
    }
    return null;
  }

  private resolveSubpathImport(spec: string, fromFile: string): Resolution | null {
    let dir: string | null = dirname(fromFile);
    while (dir !== null) {
      const pkg = this.ctx.packageJsons.get(dir);
      if (pkg) {
        if (pkg.imports && typeof pkg.imports === "object") {
          const target = resolveExportsTarget(pkg.imports, spec);
          if (target) {
            if (target.startsWith("./")) {
              const hit = this.mapToSource(dir, target.slice(2));
              if (hit) return { kind: "file", path: hit };
              return { kind: "unresolved", code: "UNRESOLVED_ALIAS" };
            }
            return this.resolve(target, fromFile);
          }
        }
        break;
      }
      dir = dir === "" ? null : dirname(dir);
    }
    return null;
  }
}

/** Resolves an `exports`/`imports` map for a subpath (".", "./x", "#x") to a target string. */
export function resolveExportsTarget(
  map: unknown,
  subpath: string,
  customConditions: readonly string[] = [],
): string | null {
  let entries: Record<string, unknown>;
  if (typeof map === "string" || Array.isArray(map)) entries = { ".": map };
  else if (map && typeof map === "object") {
    const keys = Object.keys(map);
    const isSubpathMap = keys.some((k) => k.startsWith(".") || k.startsWith("#"));
    entries = isSubpathMap ? (map as Record<string, unknown>) : { ".": map };
  } else return null;

  const conditions =
    customConditions.length > 0 ? [...customConditions, ...EXPORT_CONDITIONS] : EXPORT_CONDITIONS;
  if (subpath in entries && !subpath.includes("*")) return conditionTarget(entries[subpath], conditions);
  // Patterns: the longest prefix before "*" wins.
  let best: { key: string; star: string } | null = null;
  for (const key of Object.keys(entries)) {
    const i = key.indexOf("*");
    if (i < 0) {
      if (key.endsWith("/") && subpath.startsWith(key) && (!best || key.length > best.key.length))
        best = { key, star: subpath.slice(key.length) };
      continue;
    }
    const prefix = key.slice(0, i);
    const suffix = key.slice(i + 1);
    if (subpath.startsWith(prefix) && subpath.endsWith(suffix) && subpath.length >= key.length - 1) {
      if (!best || prefix.length > best.key.indexOf("*"))
        best = { key, star: subpath.slice(prefix.length, subpath.length - suffix.length) };
    }
  }
  if (!best) return null;
  const target = conditionTarget(entries[best.key], conditions);
  if (target === null) return null;
  return best.key.includes("*") ? target.replaceAll("*", best.star) : target + best.star;
}

function conditionTarget(value: unknown, conditions: readonly string[]): string | null {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = conditionTarget(item, conditions);
      if (hit) return hit;
    }
    return null;
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const condition of conditions) {
      if (condition in record) {
        const hit = conditionTarget(record[condition], conditions);
        if (hit) return hit;
      }
    }
  }
  return null;
}
