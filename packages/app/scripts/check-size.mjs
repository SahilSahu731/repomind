// RM-1303: the standalone map stays at or under 600 KB gzipped (everything in dist/).
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

const LIMIT = 600 * 1024;
const dir = new URL("../dist/", import.meta.url).pathname;
const files = [];
const walk = (d) => {
  for (const name of readdirSync(d)) {
    const p = path.join(d, name);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(p);
  }
};
walk(dir);
let total = 0;
for (const f of files) {
  const size = gzipSync(readFileSync(f), { level: 9 }).length;
  total += size;
  console.log(`${(size / 1024).toFixed(1).padStart(8)} KB  ${path.relative(dir, f)}`);
}
console.log(`${(total / 1024).toFixed(1).padStart(8)} KB  total (gzipped; limit ${LIMIT / 1024} KB)`);
if (total > LIMIT) {
  console.error("The standalone map is over its size budget.");
  process.exit(1);
}
