import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { create } from "tar";
import { cloneRepo } from "./cloner";

test("archive downloads extract the selected ref and preserve GitHub's missing-branch error", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "repomind-archive-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const name = "example-fixture-123";
  await mkdir(path.join(dir, name));
  await writeFile(path.join(dir, name, "README.md"), "fixture");
  const archive = path.join(dir, "source.tar.gz");
  await create({ cwd: dir, gzip: true, file: archive }, [name]);
  const bytes = new Uint8Array(await readFile(archive));
  let status = 200;
  t.mock.method(globalThis, "fetch", async (input: URL, init: RequestInit) => {
    assert.equal(input.href, "https://api.github.com/repos/example/fixture/tarball/topic%2Fbranch");
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer fixture-token");
    return new Response(bytes, { status });
  });
  const target = path.join(dir, "checkout");
  const download = () => cloneRepo("https://github.com/example/fixture", "topic/branch", target, { accessToken: "fixture-token" });
  await download();
  assert.equal(await readFile(path.join(target, "README.md"), "utf8"), "fixture");
  status = 404;
  await assert.rejects(download(), /^Error: BRANCH_NOT_FOUND:/);
});
