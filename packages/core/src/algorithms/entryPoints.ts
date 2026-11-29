import picomatch from "picomatch";
import type { EntryReason, FileNode } from "../graph/types";
import { compareBytes, isInside } from "../paths";
import type { Project, ProjectContext } from "../project/context";
import type { Resolver } from "../resolve/resolver";

const opts = { dot: true } as const;
const CODE = "{js,jsx,ts,tsx,mjs,cjs,mts,cts}";
const NEXT_APP = picomatch(
  [
    `{src/,}app/**/{page,layout,template,loading,error,not-found,global-error,global-not-found,default,route,forbidden,unauthorized}.${CODE}`,
    `{src/,}app/**/{opengraph-image,twitter-image,icon,apple-icon,sitemap,robots,manifest}.${CODE}`,
  ],
  opts,
);
const NEXT_PAGES = picomatch(`{src/,}pages/**/*.${CODE}`, opts);
const NEXT_MIDDLEWARE = picomatch(`{src/,}{middleware,proxy}.${CODE}`, opts);
const NEXT_INSTRUMENTATION = picomatch(`{src/,}instrumentation*.${CODE}`, opts);
const REACT_ROUTER = picomatch(
  [`app/root.${CODE}`, `app/routes/**/*.${CODE}`, `app/entry.{client,server}.${CODE}`],
  opts,
);
const ASTRO = picomatch(`src/pages/**/*.${CODE}`, opts);
const EXPO = picomatch(`app/**/*.${CODE}`, opts);

export interface EntryInput {
  ctx: ProjectContext;
  resolver: Resolver;
  files: readonly FileNode[];
  indexOf: ReadonlyMap<string, number>;
  fanIn: Uint32Array;
}

/**
 * Entry points by framework rules, package.json fields, and config, with the
 * `no-dependents` fallback per project (05 §3.8).
 */
export function findEntryPoints({
  ctx,
  resolver,
  files,
  indexOf,
  fanIn,
}: EntryInput): Map<number, Set<EntryReason>> {
  const reasons = new Map<number, Set<EntryReason>>();
  const add = (file: number, reason: EntryReason): void => {
    let set = reasons.get(file);
    if (!set) reasons.set(file, (set = new Set()));
    set.add(reason);
  };
  const byProject = new Map<Project, number[]>();
  files.forEach((f, i) => {
    if (f.kind === "asset") return;
    const project = ctx.projectOf(f.path);
    let list = byProject.get(project);
    if (!list) byProject.set(project, (list = []));
    list.push(i);
  });

  const configEntries = ctx.analysis.entryPoints?.length
    ? picomatch(
        ctx.analysis.entryPoints.map((p) => p.replace(/^\.\//, "")),
        opts,
      )
    : null;

  for (const project of [...ctx.projects].sort((a, b) => compareBytes(a.dir, b.dir))) {
    const members = byProject.get(project) ?? [];
    const found = new Set<number>();
    const mark = (file: number, reason: EntryReason): void => {
      add(file, reason);
      found.add(file);
    };
    const fw = new Set(project.frameworks);
    for (const i of members) {
      const f = files[i]!;
      if (f.kind === "test" || f.kind === "story" || f.kind === "types") continue;
      const local = project.dir === "" ? f.path : f.path.slice(project.dir.length + 1);
      if (fw.has("next")) {
        if (NEXT_APP(local)) mark(i, "next-app");
        else if (NEXT_PAGES(local)) mark(i, "next-pages");
        else if (NEXT_MIDDLEWARE(local)) mark(i, "next-middleware");
        else if (NEXT_INSTRUMENTATION(local)) mark(i, "next-instrumentation");
      }
      if (fw.has("react-router") && REACT_ROUTER(local)) mark(i, "react-router-route");
      if (fw.has("astro") && ASTRO(local)) mark(i, "astro-page");
      if (fw.has("expo") && EXPO(local)) mark(i, "expo-route");
      if (configEntries?.(f.path)) mark(i, "config-entry");
    }
    // Vite: <script type="module" src="…"> in index.html at the project root.
    if (fw.has("vite")) {
      const html = ctx.readText(project.dir === "" ? "index.html" : `${project.dir}/index.html`);
      if (html) {
        for (const m of html.matchAll(/<script\b[^>]*\btype\s*=\s*["']module["'][^>]*>/gi)) {
          const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(m[0])?.[1];
          if (!src || /^(https?:)?\/\//.test(src)) continue;
          const target = resolver.resolveFile(
            `${project.dir === "" ? "" : `${project.dir}/`}${src.replace(/^\.?\//, "")}`,
          );
          const index = target === null ? undefined : indexOf.get(target);
          if (index !== undefined) mark(index, "vite-html");
        }
      }
    }
    // package.json main, module, bin, and exports targets.
    const pkg = project.pkg;
    if (pkg) {
      const entry = (target: unknown, reason: EntryReason): void => {
        if (typeof target !== "string") return;
        const hit = resolver.resolveWorkspace(project.dir, { main: target }, ".");
        const index = hit === null ? undefined : indexOf.get(hit);
        if (index === undefined || !isInside(files[index]!.path, project.dir)) return;
        if (files[index]!.kind === "types" || files[index]!.kind === "asset") return;
        mark(index, reason);
      };
      entry(pkg.main, "package-main");
      entry(pkg.module, "package-main");
      if (typeof pkg.bin === "string") entry(pkg.bin, "package-bin");
      else if (pkg.bin && typeof pkg.bin === "object")
        for (const key of Object.keys(pkg.bin).sort()) entry(pkg.bin[key], "package-bin");
      for (const target of exportTargets(pkg.exports)) entry(target, "package-exports");
    }
    // Fallback: source files nobody imports, only when no other rule matched.
    if (found.size === 0) {
      let n = 0;
      for (const i of members) {
        if (files[i]!.kind !== "source" || fanIn[i] !== 0) continue;
        add(i, "no-dependents");
        if (++n >= 50) break;
      }
    }
  }
  return reasons;
}

/** Every string target in an exports map (excluding patterns), sorted. */
function exportTargets(exports: unknown): string[] {
  const out = new Set<string>();
  const visit = (value: unknown): void => {
    if (typeof value === "string") {
      if (!value.includes("*")) out.add(value);
    } else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === "object")
      Object.values(value as Record<string, unknown>).forEach(visit);
  };
  visit(exports);
  return [...out].sort(compareBytes);
}
