import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTarGz, type TarEntry } from "../../test/tarball";
import { downloadTarball } from "./download";
import { checkEntry, DEFAULT_EXTRACT_LIMITS, extractTarball } from "./extract";

/** RM-0504: hostile tarballs are rejected or skipped, and nothing lands outside the job folder. */

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "repomind-extract-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(`${relative(root, p)}/`, ...(await walk(p)));
    else out.push(relative(root, p) + (e.isSymbolicLink() ? " -> link" : ""));
  }
  return out.sort();
}

async function extract(entries: TarEntry[], limits = {}) {
  const file = join(root, "src.tgz");
  await writeFile(file, makeTarGz(entries));
  return extractTarball({ file, cwd: join(root, "job", "src"), limits });
}

const top = "acme-widgets-abc1234";

describe("extractTarball (05 §7.4)", () => {
  it("extracts regular files under the job folder, stripping the top folder", async () => {
    const r = await extract([
      { path: `${top}/`, type: "dir" },
      { path: `${top}/src/index.ts`, body: "export {}" },
      { path: `${top}/package.json`, body: "{}" },
    ]);
    expect(r).toMatchObject({ files: 2, skipped: [] });
    expect(r.commitDate?.toISOString()).toBe("2026-03-04T05:06:07.000Z");
    expect(await walk(root)).toEqual(["job/", "job/src/", "job/src/package.json", "job/src/src/", "job/src/src/index.ts", "src.tgz"]);
    expect(await readFile(join(root, "job/src/src/index.ts"), "utf8")).toBe("export {}");
  });

  it("never writes outside the job folder, whatever the archive says", async () => {
    const r = await extract([
      { path: `${top}/ok.ts`, body: "ok" },
      { path: `${top}/../../escape.txt`, body: "x" },
      { path: "../escape2.txt", body: "x" },
      { path: "/tmp/absolute.txt", body: "x" },
      { path: `${top}/link`, type: "symlink", linkpath: "/etc/passwd" },
      { path: `${top}/link/through.txt`, body: "x" },
      { path: `${top}/hard`, type: "hardlink", linkpath: "/etc/passwd" },
      { path: `${top}/rel`, type: "symlink", linkpath: "../../.." },
      { path: `${top}/tty`, type: "char" },
      { path: `${top}/disk`, type: "block" },
      { path: `${top}/pipe`, type: "fifo" },
      { path: `${top}/nul\0byte.ts`, body: "x" },
      { path: `${top}/C:\\windows.ts`, body: "x" },
    ]);
    const files = await walk(root);
    expect(files.filter((f) => !f.startsWith("job/") && f !== "src.tgz")).toEqual([]);
    expect(files.some((f) => f.includes("->"))).toBe(false);
    expect(files).not.toContain("job/src/hard");
    expect(r.skipped.map((s) => s.reason).sort()).toEqual(
      ["link", "link", "link", "special", "special", "special", "unsafe-path", "unsafe-path", "unsafe-path", "unsafe-path"].sort(),
    );
    // node-tar's PAX parser cuts a path at its NUL byte, so `nul\0byte.ts` arrives as `nul`: harmless,
    // inside the folder. The filter's NUL check stays as defence in depth.
    expect(files.filter((f) => f.includes("\0"))).toEqual([]);
    // A file "inside" the skipped symlink is just a file in a real folder.
    expect(files).toContain("job/src/link/through.txt");
  });

  it("rejects nesting bombs (over-long paths) and skips ignored folders and huge files", async () => {
    const deep = `${top}/${Array.from({ length: 300 }, () => "a").join("/")}/x.ts`;
    const r = await extract([
      { path: deep, body: "x" },
      { path: `${top}/node_modules/left-pad/index.js`, body: "x" },
      { path: `${top}/packages/a/dist/out.js`, body: "x" },
      { path: `${top}/big.json`, body: Buffer.alloc(6 * 2 ** 20) },
      { path: `${top}/fine.ts`, body: "x" },
    ]);
    expect(r.files).toBe(1);
    expect(r.skipped).toEqual([
      { path: deep.slice(top.length + 1), reason: "unsafe-path" },
      { path: "big.json", reason: "too-large" },
    ]);
    expect(await walk(join(root, "job"))).toEqual(["job/src/", "job/src/fine.ts"]);
  });

  it("ignores the archive's modes: nothing extracted is executable or readable by others", async () => {
    await extract([
      { path: `${top}/bin/`, type: "dir", mode: 0o777 },
      { path: `${top}/bin/run.sh`, body: "x", mode: 0o4777 },
    ]);
    expect((await stat(join(root, "job/src/bin"))).mode & 0o7777).toBe(0o700);
    expect((await stat(join(root, "job/src/bin/run.sh"))).mode & 0o7777).toBe(0o600);
  });

  it("stops when the job is cancelled", async () => {
    const file = join(root, "src.tgz");
    await writeFile(file, makeTarGz([{ path: `${top}/a.ts`, body: "x" }]));
    const signal = AbortSignal.abort(new Error("cancelled"));
    await expect(extractTarball({ file, cwd: join(root, "job"), signal })).rejects.not.toMatchObject({ code: "ANALYSIS_FAILED" });
    expect(await walk(join(root, "job"))).toEqual([]);
  });

  it("stops with REPO_TOO_LARGE past the file limit", async () => {
    const entries = Array.from({ length: 30 }, (_, i) => ({ path: `${top}/f${i}.ts`, body: "x" }));
    await expect(extract(entries, { maxFiles: 10 })).rejects.toMatchObject({ code: "REPO_TOO_LARGE", permanent: true });
  });

  it("stops with REPO_TOO_LARGE past the byte limit", async () => {
    const entries = Array.from({ length: 5 }, (_, i) => ({ path: `${top}/f${i}.ts`, body: Buffer.alloc(1000) }));
    await expect(extract(entries, { maxBytes: 2500 })).rejects.toMatchObject({ code: "REPO_TOO_LARGE" });
  });

  it("fails cleanly on a corrupt archive", async () => {
    const file = join(root, "bad.tgz");
    await writeFile(file, Buffer.from("not a tarball at all"));
    await expect(extractTarball({ file, cwd: join(root, "job") })).rejects.toMatchObject({ code: "ANALYSIS_FAILED" });
  });

  it("classifies entries exactly as 05 §7.4 lists", () => {
    const L = DEFAULT_EXTRACT_LIMITS;
    expect(checkEntry("t/a.ts", "File", 1, L)).toBeNull();
    expect(checkEntry("t/a", "Directory", 0, L)).toBeNull();
    expect(checkEntry("t/a", "SymbolicLink", 0, L)?.reason).toBe("link");
    expect(checkEntry("t/a", "Link", 0, L)?.reason).toBe("link");
    expect(checkEntry("t/a", "FIFO", 0, L)?.reason).toBe("special");
    expect(checkEntry("t/a", "CharacterDevice", 0, L)?.reason).toBe("special");
    expect(checkEntry("t/../a", "File", 0, L)?.reason).toBe("unsafe-path");
    expect(checkEntry("t/.git/config", "File", 0, L)?.reason).toBe("ignored-dir");
    expect(checkEntry("t/a.ts", "File", 5 * 2 ** 20 + 1, L)?.reason).toBe("too-large");
    expect(checkEntry(`t/${"x".repeat(1025)}`, "File", 1, L)?.reason).toBe("unsafe-path");
  });
});

describe("downloadTarball", () => {
  const respond = (body: BodyInit | null, init: ResponseInit = {}) => (async () => new Response(body, init)) as unknown as typeof fetch;

  it("streams to disk and counts bytes", async () => {
    const dest = join(root, "a", "src.tgz");
    const r = await downloadTarball({ url: "https://x", dest, maxBytes: 1000, fetch: respond("hello") });
    expect(r.bytes).toBe(5);
    expect((await stat(dest)).size).toBe(5);
  });

  it("stops past the byte cap even without Content-Length", async () => {
    const stream = new ReadableStream({
      start(c) {
        for (let i = 0; i < 10; i++) c.enqueue(new Uint8Array(400));
        c.close();
      },
    });
    await expect(downloadTarball({ url: "https://x", dest: join(root, "b.tgz"), maxBytes: 1000, fetch: respond(stream) })).rejects.toMatchObject({
      code: "REPO_TOO_LARGE",
    });
  });

  it("rejects early on a large Content-Length", async () => {
    await expect(
      downloadTarball({ url: "https://x", dest: join(root, "c.tgz"), maxBytes: 10, fetch: respond("x".repeat(20), { headers: { "content-length": "20" } }) }),
    ).rejects.toMatchObject({ code: "REPO_TOO_LARGE" });
  });

  it("maps 404 to REPO_NOT_FOUND and 5xx or timeouts to UPSTREAM_UNAVAILABLE", async () => {
    await expect(downloadTarball({ url: "https://x", dest: join(root, "d"), maxBytes: 10, fetch: respond(null, { status: 404 }) })).rejects.toMatchObject({
      code: "REPO_NOT_FOUND",
    });
    await expect(downloadTarball({ url: "https://x", dest: join(root, "d"), maxBytes: 10, fetch: respond(null, { status: 502 }) })).rejects.toMatchObject({
      code: "UPSTREAM_UNAVAILABLE",
    });
    const hang = (async (_: unknown, init?: RequestInit) =>
      new Promise((_r, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))))) as unknown as typeof fetch;
    await expect(downloadTarball({ url: "https://x", dest: join(root, "d"), maxBytes: 10, fetch: hang, timeoutMs: 20 })).rejects.toMatchObject({
      code: "UPSTREAM_UNAVAILABLE",
      message: "Download timed out",
    });
  });
});
