import { z } from "zod";
import {
  ALL_EDGE_FLAGS,
  DIAGNOSTIC_CODES,
  ENTRY_REASONS,
  FILE_KINDS,
  GRAPH_FORMAT,
  GRAPH_VERSION,
  LANGUAGE_IDS,
  PACKAGE_KINDS,
} from "./types";

const index = z.number().int().nonnegative();
const flags = (max: number) => z.number().int().min(0).max(max);
const diagnosticCode = z.enum(DIAGNOSTIC_CODES);

/** zod schema for RepoMind graph format v1. The JSON Schema is generated from it at build time. */
export const repoGraphSchema = z
  .object({
    format: z.literal(GRAPH_FORMAT),
    version: z.literal(GRAPH_VERSION),
    engine: z.object({
      name: z.literal("@repomind/core"),
      version: z.string(),
      compat: z.number().int().positive(),
    }),
    source: z.object({
      kind: z.enum(["github", "local"]),
      owner: z.string().optional(),
      repo: z.string().optional(),
      githubRepoId: z.number().int().positive().optional(),
      commitSha: z
        .string()
        .regex(/^[0-9a-f]{40}$/)
        .optional(),
      ref: z.string().optional(),
      analyzedAt: z.string(),
    }),
    summary: z.object({
      files: index,
      sourceFiles: index,
      edges: index,
      packages: index,
      cycles: index,
      entryPoints: index,
      loc: index,
      languages: z.partialRecord(z.enum(LANGUAGE_IDS), index),
      frameworks: z.array(z.string()),
      truncated: z.boolean(),
    }),
    files: z.array(
      z.object({
        path: z.string().min(1),
        lang: z.enum(LANGUAGE_IDS),
        kind: z.enum(FILE_KINDS),
        loc: index,
        bytes: index,
        workspace: index.optional(),
        flags: flags(31),
      }),
    ),
    packages: z.array(z.object({ name: z.string().min(1), kind: z.enum(PACKAGE_KINDS) })),
    edges: z.array(z.tuple([index, index, flags(ALL_EDGE_FLAGS)])),
    packageEdges: z.array(z.tuple([index, index, flags(ALL_EDGE_FLAGS)])),
    workspaces: z.array(z.object({ name: z.string().min(1), dir: z.string() })),
    entryPoints: z.array(z.object({ file: index, reasons: z.array(z.enum(ENTRY_REASONS)).min(1) })),
    cycles: z.array(z.array(index).min(1)),
    diagnostics: z.object({
      unresolved: z.array(z.object({ file: index, specifier: z.string(), code: diagnosticCode })),
      skipped: z.array(z.object({ path: z.string(), code: diagnosticCode })),
      totals: z.partialRecord(diagnosticCode, index),
    }),
    importSites: z
      .array(
        z.object({
          file: index,
          line: z.number().int().positive(),
          column: z.number().int().positive(),
          specifier: z.string(),
          flags: flags(ALL_EDGE_FLAGS),
          to: index.optional(),
          pkg: index.optional(),
        }),
      )
      .optional(),
  })
  .strict();
