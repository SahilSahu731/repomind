import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import GithubSlugger from "github-slugger";
import { DOCS, type DocPage } from "@/content/docs/registry";

export interface DocHeading {
  id: string;
  text: string;
  level: 2 | 3;
}

export interface DocSearchEntry {
  slug: string;
  title: string;
  headings: Array<{ id: string; text: string }>;
}

const DOCS_DIR = path.join(process.cwd(), "src/content/docs");

/** Plain text of a markdown heading: what rehype-slug sees after MDX renders it. */
export function headingText(markdown: string): string {
  return markdown
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_]{1,2}([^*_]+)[*_]{1,2}/g, "$1")
    .trim();
}

/**
 * `##` and `###` headings of an MDX source, with the ids rehype-slug gives them (both use
 * github-slugger in document order). Fenced code blocks are skipped.
 */
export function extractHeadings(source: string): DocHeading[] {
  const slugger = new GithubSlugger();
  const out: DocHeading[] = [];
  let fenced = false;
  for (const line of source.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!m) continue;
    const text = headingText(m[2]!);
    const id = slugger.slug(text);
    const level = m[1]!.length;
    if (level === 2 || level === 3) out.push({ id, text, level });
  }
  return out;
}

const cache = new Map<string, DocHeading[]>();

export function docHeadings(slug: string): DocHeading[] {
  let hit = cache.get(slug);
  if (!hit) {
    hit = extractHeadings(readFileSync(path.join(DOCS_DIR, `${slug}.mdx`), "utf8"));
    cache.set(slug, hit);
  }
  return hit;
}

/** Titles and headings of every page, for the client-side docs search (RM-0804). */
export function docsSearchIndex(): DocSearchEntry[] {
  return DOCS.map((d: DocPage) => ({
    slug: d.slug,
    title: d.title,
    headings: docHeadings(d.slug).map(({ id, text }) => ({ id, text })),
  }));
}
