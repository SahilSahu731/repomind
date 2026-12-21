/**
 * Live graph benchmark (RM-1802): time of one update on a synthetic
 * 10,000-file repository, per scope (edit, added file, tsconfig change).
 *
 *   pnpm bench:live [--files 10000] [--check]
 *
 * --check fails when the median one-file edit exceeds 200 ms.
 */
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { createLiveGraph, healthFlags, repoAreas, type LiveUpdate } from "../src/index";

const { values } = parseArgs({
  options: { files: { type: "string", default: "10000" }, check: { type: "boolean", default: false } },
});
const N = Number(values.files);
const EDIT_BUDGET_MS = 200;

const root = mkdtempSync(path.join(tmpdir(), "repomind-live-"));
const fileOf = (i: number) => `src/m${Math.floor(i / 100)}/f${i}.ts`;
try {
  writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "bench", main: fileOf(0) }));
  writeFileSync(path.join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true } }));
  for (let i = 0; i < N; i++) {
    if (i % 100 === 0) mkdirSync(path.join(root, path.dirname(fileOf(i))), { recursive: true });
    const imports = [1, 7, 31]
      .map((d) => i + d)
      .filter((j) => j < N)
      .map((j) => `import { v${j} } from "../m${Math.floor(j / 100)}/f${j}";`)
      .join("\n");
    writeFileSync(
      path.join(root, fileOf(i)),
      `${imports}\nexport const v${i} = ${i};\nexport function g${i}(x: number) { return x + ${i}; }\n`,
    );
  }

  let t = performance.now();
  const live = await createLiveGraph({ root });
  console.log(
    `initial analysis: ${(performance.now() - t).toFixed(0)} ms (${live.graph.files.length} files)`,
  );

  const start = live.graph;
  const runs: Record<LiveUpdate["scope"], number[]> = { edits: [], files: [], full: [] };
  const record = (u: LiveUpdate) => {
    runs[u.scope].push(u.ms);
    const steps = Object.entries(u.timings).map(([k, v]) => `${k} ${v.toFixed(0)}`);
    console.log(`  ${u.scope.padEnd(5)} ${u.ms.toFixed(0).padStart(5)} ms  (${steps.join(", ")})`);
  };
  const target = path.join(root, fileOf(Math.floor(N / 2)));
  for (let k = 0; k < 9; k++) {
    appendFileSync(target, `export const e${k} = ${k};\n`);
    record(await live.update([target]));
  }
  for (let k = 0; k < 3; k++) {
    const added = path.join(path.dirname(target), `new${k}.ts`);
    writeFileSync(added, `export const n${k} = ${k};\n`);
    record(await live.update([added]));
  }
  for (let k = 0; k < 3; k++) {
    writeFileSync(
      path.join(root, "tsconfig.json"),
      JSON.stringify({ compilerOptions: { strict: k % 2 === 0 } }),
    );
    record(await live.update([path.join(root, "tsconfig.json")]));
  }

  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? NaN;
  console.log("median per scope:");
  for (const [scope, xs] of Object.entries(runs))
    console.log(`  ${scope.padEnd(5)} ${median(xs).toFixed(0)} ms`);
  // What each open session adds to an update (RM-1804): health flags against its start.
  const baseAreas = repoAreas(start);
  const health: number[] = [];
  for (let k = 0; k < 5; k++) {
    const h = performance.now();
    healthFlags(start, live.graph, { baseAreas });
    health.push(performance.now() - h);
  }
  console.log(`  health flags per session ${median(health).toFixed(0)} ms`);
  t = median(runs.edits);
  if (values.check && t > EDIT_BUDGET_MS) {
    console.error(`one-file edit median ${t.toFixed(0)} ms exceeds ${EDIT_BUDGET_MS} ms`);
    process.exitCode = 1;
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
