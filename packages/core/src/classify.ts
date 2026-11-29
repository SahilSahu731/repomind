import picomatch from "picomatch";
import type { FileKind, LanguageId } from "./graph/types";
import { basename, extname } from "./paths";

/** Extensions the JS/TS adapter parses. */
export const JS_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"] as const;
const JS_EXT_SET = new Set<string>(JS_EXTENSIONS);

const LANG_BY_EXT: Readonly<Record<string, LanguageId>> = {
  ".ts": "ts",
  ".mts": "ts",
  ".cts": "ts",
  ".tsx": "tsx",
  ".js": "js",
  ".mjs": "js",
  ".cjs": "js",
  ".jsx": "jsx",
  ".json": "json",
  ".css": "css",
  ".scss": "css",
  ".sass": "css",
  ".less": "css",
  ".py": "py",
};

/** Language by extension (05 §3.3); other imported files are "asset". */
export function languageOf(path: string): LanguageId {
  return LANG_BY_EXT[extname(path)] ?? "asset";
}

export function isParseable(path: string): boolean {
  return JS_EXT_SET.has(extname(path));
}

/** Known binary extensions (05 §3.2 step 6). */
export const BINARY_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".avif",
  ".ico",
  ".bmp",
  ".tif",
  ".tiff",
  ".heic",
  ".psd",
  ".pdf",
  ".zip",
  ".gz",
  ".tgz",
  ".bz2",
  ".xz",
  ".7z",
  ".rar",
  ".tar",
  ".zst",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".eot",
  ".mp3",
  ".mp4",
  ".m4a",
  ".mov",
  ".avi",
  ".webm",
  ".wav",
  ".ogg",
  ".flac",
  ".mkv",
  ".wasm",
  ".exe",
  ".dll",
  ".so",
  ".dylib",
  ".bin",
  ".class",
  ".jar",
  ".node",
  ".pyc",
  ".o",
  ".a",
  ".sqlite",
  ".db",
  ".glb",
  ".gltf",
  ".fbx",
  ".blend",
]);

const opts = { dot: true } as const;
const GENERATED = picomatch(["**/__generated__/**", "**/*.generated.*", "**/generated/**"], opts);
const TYPES = picomatch(["**/*.d.ts", "**/*.d.mts", "**/*.d.cts"], opts);
const TEST_ANYWHERE = picomatch(["**/*.{test,spec}.*", "**/__tests__/**", "**/__mocks__/**"], opts);
const TEST_DIRS = new Set(["test", "tests", "e2e", "cypress", "playwright"]);
const STORY = picomatch(["**/*.stories.*", "**/*.story.*", "**/.storybook/**", ".storybook/**"], opts);
const CONFIG_NAMES = picomatch(
  [
    "*.config.{js,cjs,mjs,ts,cts,mts}",
    ".eslintrc.*",
    "eslint.config.*",
    "babel.config.*",
    "jest.config.*",
    "vitest.config.*",
    "vite.config.*",
    "next.config.*",
    "tailwind.config.*",
    "postcss.config.*",
    "rollup.config.*",
    "webpack.config.*",
    "tsup.config.*",
    "playwright.config.*",
    "drizzle.config.*",
    "prettier.config.*",
  ],
  opts,
);

export interface ClassifyInput {
  /** Repo-relative path. */
  path: string;
  /** Workspace (or root) directory the file belongs to; "" for the repo root. */
  projectDir: string;
  /** `.gitattributes` says linguist-generated. */
  linguistGenerated: boolean;
  /** The first 5 lines contain `@generated` or `DO NOT EDIT`. */
  generatedHeader: boolean;
  /** Not code (an imported JSON/CSS/image file). */
  asset: boolean;
}

/** File kind (05 §3.3). First match wins. */
export function classify(input: ClassifyInput): FileKind {
  const { path, projectDir } = input;
  if (input.linguistGenerated || input.generatedHeader || GENERATED(path)) return "generated";
  if (TYPES(path)) return "types";
  const local = projectDir === "" ? path : path.slice(projectDir.length + 1);
  const top = local.includes("/") ? local.slice(0, local.indexOf("/")) : "";
  const repoTop = path.includes("/") ? path.slice(0, path.indexOf("/")) : "";
  if (TEST_ANYWHERE(path) || TEST_DIRS.has(top) || TEST_DIRS.has(repoTop)) return "test";
  if (STORY(path)) return "story";
  if (input.asset) return "asset";
  const atProjectRoot = !local.includes("/") || !path.includes("/");
  if (atProjectRoot && CONFIG_NAMES(basename(path))) return "config";
  return "source";
}

const HEADER_MARKERS = /@generated|DO NOT EDIT/;

/** Checks the first 5 lines for a generated-file marker. */
export function hasGeneratedHeader(text: string): boolean {
  let end = 0;
  for (let line = 0; line < 5; line++) {
    const next = text.indexOf("\n", end);
    if (next < 0) {
      end = text.length;
      break;
    }
    end = next + 1;
  }
  return HEADER_MARKERS.test(text.slice(0, Math.min(end, 2000)));
}
