import picomatch from "picomatch";

interface AttributeRule {
  match: (path: string) => boolean;
  generated?: boolean;
  vendored?: boolean;
}

/** Linguist attributes from `.gitattributes` files (05 §3.2 step 4). Last matching rule wins. */
export class GitAttributes {
  private readonly rules: AttributeRule[] = [];

  /** Adds the rules of a `.gitattributes` file located in `dir` (repo-relative, "" for root). */
  add(dir: string, content: string): void {
    for (const raw of content.split(/\r?\n/)) {
      const line = raw.trim();
      if (line === "" || line.startsWith("#")) continue;
      const [pattern, ...attrs] = line.split(/\s+/);
      if (!pattern || pattern.startsWith("[")) continue;
      const rule: AttributeRule = { match: compilePattern(dir, pattern) };
      for (const attr of attrs) {
        const value = parseAttr(attr, "linguist-generated");
        if (value !== undefined) rule.generated = value;
        const vendored = parseAttr(attr, "linguist-vendored");
        if (vendored !== undefined) rule.vendored = vendored;
      }
      if (rule.generated !== undefined || rule.vendored !== undefined) this.rules.push(rule);
    }
  }

  lookup(path: string): { generated: boolean; vendored: boolean } {
    let generated = false;
    let vendored = false;
    for (const rule of this.rules) {
      if (!rule.match(path)) continue;
      if (rule.generated !== undefined) generated = rule.generated;
      if (rule.vendored !== undefined) vendored = rule.vendored;
    }
    return { generated, vendored };
  }

  get size(): number {
    return this.rules.length;
  }
}

function parseAttr(attr: string, name: string): boolean | undefined {
  if (attr === name || attr === `${name}=true`) return true;
  if (attr === `-${name}` || attr === `!${name}` || attr === `${name}=false`) return false;
  return undefined;
}

function compilePattern(dir: string, pattern: string): (path: string) => boolean {
  let p = pattern;
  const anchored = p.startsWith("/") || p.slice(0, -1).includes("/");
  if (p.startsWith("/")) p = p.slice(1);
  if (p.endsWith("/")) p = `${p}**`;
  const glob = anchored ? p : `**/${p}`;
  const full = dir === "" ? glob : `${dir}/${glob}`;
  return picomatch(full, { dot: true });
}
