/**
 * node:sqlite loader. Node 22 marks the module experimental and prints a warning on first load;
 * that one warning is noise for CLI and MCP users (ADR-021), so only it is dropped.
 */
import { createRequire } from "node:module";
import type * as Sqlite from "node:sqlite";
import type { DatabaseSync } from "node:sqlite";

export type Database = DatabaseSync;

const require = createRequire(import.meta.url);
let loaded: typeof Sqlite | undefined;

function load(): typeof Sqlite {
  if (loaded) return loaded;
  const emit = process.emitWarning;
  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    const text = typeof warning === "string" ? warning : warning.message;
    if (/SQLite is an experimental feature/.test(text)) return;
    (emit as (...args: unknown[]) => void).call(process, warning, ...rest);
  }) as typeof process.emitWarning;
  try {
    loaded = require("node:sqlite") as typeof Sqlite;
  } finally {
    process.emitWarning = emit;
  }
  return loaded;
}

export function openDatabase(file: string): Database {
  return new (load().DatabaseSync)(file);
}
