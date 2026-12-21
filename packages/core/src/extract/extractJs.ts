/**
 * JS/TS import extraction with oxc-parser (05 §3.5). Runs inside parse worker
 * threads, so it imports nothing but packages (types are erased).
 */
import { readFileSync } from "node:fs";
import { parseSync } from "oxc-parser";

/** Mirrors `EdgeFlags` in graph/types.ts (checked by a unit test). */
export const F = { STATIC: 1, DYNAMIC: 2, REQUIRE: 4, TYPE_ONLY: 8, REEXPORT: 16, SIDE_EFFECT: 32 } as const;

export interface RawImport {
  specifier: string;
  flags: number;
  /** 1-based. */
  line: number;
  /** 1-based. */
  column: number;
}

export interface ExtractProblem {
  code: "DYNAMIC_EXPRESSION" | "UNSUPPORTED_PATTERN";
  /** Source text of the expression (trimmed to 120 characters). */
  text: string;
  line: number;
  column: number;
}

export interface Extracted {
  imports: RawImport[];
  problems: ExtractProblem[];
  onlyReexports: boolean;
  parseError?: string;
  loc: number;
  bytes: number;
  generatedHeader: boolean;
  /** NUL byte in the first 8 KB. */
  binary?: boolean;
  /** Over maxParseBytes; not parsed. */
  tooLarge?: boolean;
  /** More than maxImportsPerFile imports; the list was cut. */
  importsCapped?: boolean;
}

export interface ExtractOptions {
  maxParseBytes: number;
  maxImportsPerFile: number;
}

type Node = { type: string; start: number; end: number; [key: string]: unknown };

const GENERATED_MARKER = /@generated|DO NOT EDIT/;

function langOf(file: string): "ts" | "tsx" | "jsx" | "dts" {
  if (/\.d\.[mc]?ts$/.test(file)) return "dts";
  if (/\.[mc]?ts$/.test(file)) return "ts";
  if (file.endsWith(".tsx")) return "tsx";
  return "jsx";
}

function lineStarts(text: string): number[] {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return starts;
}

function position(starts: number[], offset: number): { line: number; column: number } {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid]! <= offset) lo = mid;
    else hi = mid - 1;
  }
  return { line: lo + 1, column: offset - starts[lo]! + 1 };
}

/** Literal string value of `import(…)`/`require(…)` arguments, or null for expressions. */
function literalValue(node: Node | undefined): string | null {
  if (!node) return null;
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type === "TemplateLiteral") {
    const expressions = node.expressions as unknown[];
    const quasis = node.quasis as Array<{ value: { cooked: string | null } }>;
    if (expressions.length === 0 && quasis.length === 1) return quasis[0]!.value.cooked ?? null;
  }
  return null;
}

function countLines(text: string): number {
  if (text.length === 0) return 0;
  let n = 1;
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) n++;
  return text.endsWith("\n") ? n - 1 : n;
}

/** Extracts imports from source text. Pure; never throws for bad input. */
export function extractSource(
  file: string,
  text: string,
  options: Pick<ExtractOptions, "maxImportsPerFile">,
): Omit<Extracted, "bytes" | "binary" | "tooLarge"> {
  const lang = langOf(file);
  const result = parseSync(file, text, { lang, sourceType: "unambiguous", preserveParens: false });
  const starts = lineStarts(text);
  const imports: RawImport[] = [];
  const problems: ExtractProblem[] = [];
  const add = (specifier: string, flags: number, offset: number): void => {
    // Error recovery can produce an empty specifier (e.g. oxc on Flow files); it is never a real module.
    if (specifier === "") return;
    imports.push({ specifier, flags, ...position(starts, offset) });
  };
  const problem = (code: ExtractProblem["code"], node: Node): void => {
    problems.push({
      code,
      text: text.slice(node.start, Math.min(node.end, node.start + 120)),
      ...position(starts, node.start),
    });
  };

  const mod = result.module;
  for (const imp of mod.staticImports) {
    const entries = imp.entries;
    let flags = F.STATIC;
    if (entries.length === 0) flags |= F.SIDE_EFFECT;
    else if (entries.every((e) => e.isType)) flags |= F.TYPE_ONLY;
    add(imp.moduleRequest.value, flags, imp.moduleRequest.start);
  }
  for (const exp of mod.staticExports) {
    // Only `export … from "x"`. oxc also lists "indirect exports" of imported
    // bindings (`import { a } from "x"; export { a }`) with the import's
    // request; there the exported name comes after the request.
    const fromEntries = exp.entries.filter((e) => e.moduleRequest && e.start < e.moduleRequest.start);
    if (fromEntries.length === 0) continue;
    const request = fromEntries[0]!.moduleRequest!;
    const typeOnly = fromEntries.every((e) => e.isType);
    add(request.value, typeOnly ? F.REEXPORT | F.TYPE_ONLY : F.STATIC | F.REEXPORT, request.start);
  }

  // oxc builds the JS AST lazily: touching `program` costs ~3× the parse.
  // Only read it when the text can contain an AST-only form, or for index
  // files (barrel detection only applies to index.*).
  const isIndex = /(^|\/)index\.[^/]+$/.test(file);
  const importEquals = /\bimport\s+[\w$]+\s*=\s*require\s*\(/.test(text);
  const importCalls = countOccurrences(text, "import(");
  const needsWalk =
    text.includes("require") || text.includes("import.meta") || importCalls > mod.dynamicImports.length;
  const body = isIndex || importEquals || needsWalk ? (result.program.body as unknown as Node[]) : [];
  let onlyReexports = isIndex && body.length > 0;
  let sawReexport = false;
  for (const stmt of isIndex || importEquals ? body : []) {
    switch (stmt.type) {
      case "ExportAllDeclaration":
        sawReexport = true;
        break;
      case "ExportNamedDeclaration":
        // `export { a } from "./a"`, `export { a }` (of an import), and type exports keep a barrel.
        if (stmt.source) sawReexport = true;
        else if (stmt.declaration && stmt.exportKind !== "type") onlyReexports = false;
        break;
      case "ImportDeclaration":
      case "TSInterfaceDeclaration":
      case "TSTypeAliasDeclaration":
        break;
      case "ExpressionStatement":
        if (typeof stmt.directive !== "string") onlyReexports = false;
        break;
      case "TSImportEqualsDeclaration": {
        const ref = stmt.moduleReference as Node;
        if (ref.type === "TSExternalModuleReference") {
          const value = literalValue(ref.expression as Node);
          if (value !== null) add(value, F.REQUIRE, (ref.expression as Node).start);
        }
        onlyReexports = false;
        break;
      }
      default:
        onlyReexports = false;
    }
  }

  // Dynamic imports from the module record (spans include the quotes).
  for (const dyn of mod.dynamicImports) {
    const raw = text.slice(dyn.moduleRequest.start, dyn.moduleRequest.end).trim();
    const match = /^(['"])([^'"\\\n]*)\1$/.exec(raw) ?? /^`([^`$\\]*)`$/.exec(raw);
    const value = match ? (match.length === 3 ? match[2]! : match[1]!) : null;
    if (value !== null) add(value, F.DYNAMIC, dyn.moduleRequest.start);
    else problem("DYNAMIC_EXPRESSION", { type: "ImportExpression", start: dyn.start, end: dyn.end });
  }

  // CommonJS and TypeScript-only forms need an AST walk; skip it when the text can't contain them.
  if (needsWalk) {
    walk(result.program as unknown as Node, (node) => {
      if (node.type === "CallExpression") {
        const callee = node.callee as Node;
        const args = node.arguments as Node[];
        if (callee.type === "Identifier" && callee.name === "require" && args.length >= 1) {
          const value = literalValue(args[0]);
          if (value !== null) add(value, F.REQUIRE, args[0]!.start);
          else problem("DYNAMIC_EXPRESSION", node);
        } else if (callee.type === "MemberExpression" && !callee.computed) {
          const object = callee.object as Node;
          const property = (callee.property as Node).name;
          if (object.type === "Identifier" && object.name === "require") {
            if (property === "resolve" && args.length >= 1) {
              const value = literalValue(args[0]);
              if (value !== null) add(value, F.REQUIRE, args[0]!.start);
            } else if (property === "context") problem("UNSUPPORTED_PATTERN", node);
          } else if (object.type === "MetaProperty" && (property === "glob" || property === "globEager")) {
            problem("UNSUPPORTED_PATTERN", node);
          }
        }
      } else if (node.type === "TSImportType") {
        const arg = (node.argument ?? node.source) as Node | undefined;
        const literal = arg?.type === "TSLiteralType" ? (arg.literal as Node) : arg;
        const value = literalValue(literal);
        if (value !== null && literal) add(value, F.STATIC | F.TYPE_ONLY, literal.start);
      }
    });
  }

  // Triple-slash path references before the first statement.
  const references = text.includes("<reference");
  const firstStatement = references
    ? ((result.program.body as unknown as Node[])[0]?.start ?? text.length)
    : 0;
  for (const comment of references ? result.comments : []) {
    if (comment.start > firstStatement) break;
    if (comment.type !== "Line") continue;
    const m = /^\/\s*<reference\s+path\s*=\s*["']([^"']+)["']/.exec(comment.value);
    if (m) add(m[1]!, F.STATIC | F.TYPE_ONLY, comment.start);
  }

  imports.sort((a, b) => a.line - b.line || a.column - b.column);
  let importsCapped = false;
  if (imports.length > options.maxImportsPerFile) {
    imports.length = options.maxImportsPerFile;
    importsCapped = true;
  }
  const out: Omit<Extracted, "bytes" | "binary" | "tooLarge"> = {
    imports,
    problems,
    onlyReexports: onlyReexports && sawReexport,
    loc: countLines(text),
    generatedHeader: GENERATED_MARKER.test(text.slice(0, nthLineEnd(text, 5))),
  };
  if (result.errors.length > 0) out.parseError = result.errors[0]!.message;
  if (importsCapped) out.importsCapped = true;
  return out;
}

function countOccurrences(text: string, needle: string): number {
  let n = 0;
  for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + needle.length)) n++;
  return n;
}

function nthLineEnd(text: string, n: number): number {
  let end = 0;
  for (let i = 0; i < n; i++) {
    const next = text.indexOf("\n", end);
    if (next < 0) return Math.min(text.length, 4000);
    end = next + 1;
  }
  return Math.min(end, 4000);
}

/** Iterative AST walk over plain oxc ESTree objects. */
function walk(root: Node, visit: (node: Node) => void): void {
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const value = stack.pop();
    if (Array.isArray(value)) {
      for (let i = value.length - 1; i >= 0; i--) stack.push(value[i]);
      continue;
    }
    if (value === null || typeof value !== "object") continue;
    const node = value as Node;
    if (typeof node.type === "string") visit(node);
    for (const key in node) {
      if (key === "type" || key === "start" || key === "end" || key === "range" || key === "loc") continue;
      const child = node[key];
      if (child !== null && typeof child === "object") stack.push(child);
    }
  }
}

/** Reads, checks, and extracts one file from disk. */
export function extractFile(absPath: string, relPath: string, options: ExtractOptions): Extracted {
  let buffer: Buffer;
  try {
    buffer = readFileSync(absPath);
  } catch {
    return {
      imports: [],
      problems: [],
      onlyReexports: false,
      loc: 0,
      bytes: 0,
      generatedHeader: false,
      parseError: "unreadable",
    };
  }
  const bytes = buffer.length;
  if (bytes > options.maxParseBytes) {
    return {
      imports: [],
      problems: [],
      onlyReexports: false,
      loc: 0,
      bytes,
      generatedHeader: false,
      tooLarge: true,
    };
  }
  if (buffer.subarray(0, 8192).includes(0)) {
    return {
      imports: [],
      problems: [],
      onlyReexports: false,
      loc: 0,
      bytes,
      generatedHeader: false,
      binary: true,
    };
  }
  return { ...extractSource(relPath, buffer.toString("utf8"), options), bytes };
}
