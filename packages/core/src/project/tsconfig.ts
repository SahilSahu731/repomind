import picomatch from "picomatch";
import { basename, dirname, joinPath, normalizePath } from "../paths";
import { parseJsonc } from "./jsonc";

export interface PathMapping {
  /** The `paths` key, e.g. "@/*". */
  key: string;
  prefix: string;
  suffix: string;
  wildcard: boolean;
  /** Repo-relative target patterns (may contain one "*"). */
  targets: string[];
}

export interface ResolvedTsconfig {
  /** Repo-relative path of the config file. */
  path: string;
  dir: string;
  /** Repo-relative baseUrl, if set anywhere in the extends chain. */
  baseUrl?: string;
  /** Sorted: exact keys first, then by longest prefix. */
  paths: PathMapping[];
  /** Repo-relative paths of referenced configs. */
  references: string[];
  /** `compilerOptions.customConditions`, tried before the standard export conditions. */
  customConditions: string[];
  covers: (file: string) => boolean;
}

interface RawConfig {
  extends?: unknown;
  compilerOptions?: { baseUrl?: unknown; paths?: unknown; customConditions?: unknown };
  include?: unknown;
  exclude?: unknown;
  files?: unknown;
  references?: unknown;
}

interface Layer {
  /** Directory of the config that defined each value. */
  baseUrl?: { value: string; dir: string };
  paths?: { value: Record<string, string[]>; dir: string };
  customConditions?: string[];
  include?: { value: string[]; dir: string };
  exclude?: { value: string[]; dir: string };
  files?: { value: string[]; dir: string };
}

export interface TsconfigLoaderInput {
  /** Repo-relative paths of every tsconfig*.json / jsconfig.json found. */
  configPaths: string[];
  fileExists: (path: string) => boolean;
  readText: (path: string) => string | undefined;
  /** Resolves an in-repo package specifier used in `extends` (workspace packages). */
  resolvePackageFile: (specifier: string) => string | undefined;
  onExtendsMissing: (configPath: string, target: string) => void;
}

const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

/** Loads every tsconfig/jsconfig, following `extends` chains (05 §3.4). */
export class TsconfigTable {
  private readonly raw = new Map<string, RawConfig | null>();
  private readonly layers = new Map<string, Layer>();
  readonly configs = new Map<string, ResolvedTsconfig>();

  constructor(private readonly input: TsconfigLoaderInput) {
    for (const p of [...input.configPaths].sort()) this.configs.set(p, this.resolve(p));
  }

  private read(p: string): RawConfig | null {
    if (!this.raw.has(p)) {
      const text = this.input.readText(p);
      const parsed = text === undefined ? undefined : parseJsonc(text);
      this.raw.set(
        p,
        parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as RawConfig) : null,
      );
    }
    return this.raw.get(p) ?? null;
  }

  private extendsTarget(from: string, target: string): string | undefined {
    const dir = dirname(from);
    if (target.startsWith("./") || target.startsWith("../") || target.startsWith("/")) {
      const base = normalizePath(joinPath(dir, target.replace(/^\//, "")));
      if (base === null) return undefined;
      for (const candidate of [base, `${base}.json`, joinPath(base, "tsconfig.json")]) {
        if (this.input.fileExists(candidate)) return candidate;
      }
      return undefined;
    }
    return this.input.resolvePackageFile(target);
  }

  private layer(p: string, stack: Set<string> = new Set()): Layer {
    const cached = this.layers.get(p);
    if (cached) return cached;
    const config = this.read(p);
    const dir = dirname(p);
    let layer: Layer = {};
    if (config) {
      const parents =
        typeof config.extends === "string"
          ? [config.extends]
          : isStringArray(config.extends)
            ? config.extends
            : [];
      for (const parent of parents) {
        const target = this.extendsTarget(p, parent);
        if (!target) {
          this.input.onExtendsMissing(p, parent);
          continue;
        }
        if (stack.has(target)) continue;
        stack.add(p);
        layer = { ...layer, ...this.layer(target, stack) };
      }
      const co = config.compilerOptions;
      if (co && typeof co === "object") {
        if (typeof co.baseUrl === "string") layer.baseUrl = { value: co.baseUrl, dir };
        if (co.paths && typeof co.paths === "object" && !Array.isArray(co.paths)) {
          const paths: Record<string, string[]> = {};
          for (const [key, targets] of Object.entries(co.paths as Record<string, unknown>)) {
            if (isStringArray(targets)) paths[key] = targets;
          }
          layer.paths = { value: paths, dir };
        }
        if (isStringArray(co.customConditions)) layer.customConditions = co.customConditions;
      }
      if (isStringArray(config.include)) layer.include = { value: config.include, dir };
      if (isStringArray(config.exclude)) layer.exclude = { value: config.exclude, dir };
      if (isStringArray(config.files)) layer.files = { value: config.files, dir };
    }
    this.layers.set(p, layer);
    return layer;
  }

  private resolve(p: string): ResolvedTsconfig {
    const dir = dirname(p);
    const layer = this.layer(p);
    const config = this.read(p);
    const baseUrl = layer.baseUrl
      ? (normalizePath(joinPath(layer.baseUrl.dir, layer.baseUrl.value)) ?? undefined)
      : undefined;
    const pathsBase = baseUrl ?? layer.paths?.dir ?? dir;
    const paths: PathMapping[] = [];
    for (const [key, targets] of Object.entries(layer.paths?.value ?? {})) {
      const star = key.indexOf("*");
      paths.push({
        key,
        wildcard: star >= 0,
        prefix: star >= 0 ? key.slice(0, star) : key,
        suffix: star >= 0 ? key.slice(star + 1) : "",
        targets: targets.map((t) => normalizePath(joinPath(pathsBase, t)) ?? "").filter((t) => t !== ""),
      });
    }
    paths.sort(
      (a, b) =>
        Number(a.wildcard) - Number(b.wildcard) ||
        b.prefix.length - a.prefix.length ||
        (a.key < b.key ? -1 : 1),
    );

    const references: string[] = [];
    if (config && Array.isArray(config.references)) {
      for (const ref of config.references as unknown[]) {
        const refPath = ref && typeof ref === "object" ? (ref as { path?: unknown }).path : undefined;
        if (typeof refPath !== "string") continue;
        const base = normalizePath(joinPath(dir, refPath));
        if (base === null) continue;
        const target = this.input.fileExists(base) ? base : joinPath(base, "tsconfig.json");
        if (this.input.fileExists(target)) references.push(target);
      }
    }
    const result: ResolvedTsconfig = {
      path: p,
      dir,
      paths,
      references,
      customConditions: layer.customConditions ?? [],
      covers: buildCovers(dir, layer),
    };
    if (baseUrl !== undefined) result.baseUrl = baseUrl;
    return result;
  }

  /**
   * The nearest config for a file: the closest tsconfig.json (then
   * jsconfig.json) whose include/files cover it, following solution-style
   * `references`. Falls back to the nearest config at all.
   */
  nearest(file: string): ResolvedTsconfig | undefined {
    let fallback: ResolvedTsconfig | undefined;
    let dir = dirname(file);
    for (;;) {
      for (const name of ["tsconfig.json", "jsconfig.json"]) {
        const config = this.configs.get(joinPath(dir, name));
        if (!config) continue;
        fallback ??= config;
        if (config.covers(file)) return config;
        for (const ref of config.references) {
          const referenced = this.configs.get(ref);
          if (referenced?.covers(file)) return referenced;
        }
      }
      if (dir === "") return fallback;
      dir = dirname(dir);
    }
  }
}

function toGlob(dir: string, pattern: string): string {
  let p = pattern.replace(/^\.\//, "");
  const last = basename(p);
  if (!/[*?]/.test(last) && !last.includes(".")) p = `${p.replace(/\/$/, "")}/**/*`;
  return normalizePath(joinPath(dir, p)) ?? p;
}

function buildCovers(dir: string, layer: Layer): (file: string) => boolean {
  const files = new Set(
    (layer.files?.value ?? []).map((f) => normalizePath(joinPath(layer.files!.dir, f)) ?? ""),
  );
  const includeSpec = layer.include ?? (layer.files ? undefined : { value: ["**/*"], dir });
  const include = includeSpec ? picomatch(includeSpec.value.map((p) => toGlob(includeSpec.dir, p))) : null;
  const excludeSpec = layer.exclude?.value ?? ["node_modules", "bower_components", "jspm_packages"];
  const excludeDir = layer.exclude?.dir ?? dir;
  const exclude = picomatch(excludeSpec.map((p) => toGlob(excludeDir, p)));
  return (file) => files.has(file) || (include !== null && include(file) && !exclude(file));
}
