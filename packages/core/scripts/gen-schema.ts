/** Writes schema/graph-v1.json (JSON Schema) from the zod schema. Run by `pnpm build`. */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { repoGraphSchema } from "../src/graph/schema";

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "schema", "graph-v1.json");
const schema = {
  $id: "https://repomind.dev/schema/graph-v1.json",
  title: "RepoMind graph format v1",
  ...z.toJSONSchema(repoGraphSchema, { target: "draft-2020-12" }),
};
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(schema, null, 2)}\n`);
