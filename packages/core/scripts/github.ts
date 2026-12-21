/**
 * Dev-only GitHub helpers for `pnpm analyze --github` and the benchmarks.
 * The hardened fetcher (size caps, entry filters) is RM-0504 in the worker.
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";

const pkt = (s: string): string => (Buffer.byteLength(s) + 4).toString(16).padStart(4, "0") + s;

/** Resolves a ref (or HEAD) to a commit SHA with git protocol v2 `ls-refs` (05 §10.3), no API quota used. */
export async function resolveRef(
  owner: string,
  repo: string,
  ref?: string,
): Promise<{ sha: string; ref: string }> {
  if (ref && /^[0-9a-f]{40}$/.test(ref)) return { sha: ref, ref };
  const prefixes = ref ? [`ref-prefix refs/heads/${ref}\n`, `ref-prefix refs/tags/${ref}\n`] : [];
  const body =
    pkt("command=ls-refs\n") +
    "0001" +
    pkt("symrefs\n") +
    pkt("peel\n") +
    pkt("ref-prefix HEAD\n") +
    prefixes.map(pkt).join("") +
    "0000";
  const res = await fetch(`https://github.com/${owner}/${repo}.git/git-upload-pack`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-git-upload-pack-request",
      "Git-Protocol": "version=2",
      "User-Agent": "git/2.45 repomind-dev",
    },
    body,
  });
  if (!res.ok)
    throw new Error(`ls-refs for ${owner}/${repo} failed with HTTP ${res.status} (missing or private?)`);
  const buf = Buffer.from(await res.arrayBuffer());
  const refs = new Map<string, string>();
  let head: { sha: string; target?: string } | undefined;
  for (let i = 0; i < buf.length;) {
    const len = parseInt(buf.subarray(i, i + 4).toString(), 16);
    if (len <= 1) {
      i += 4;
      continue;
    }
    const [sha = "", name = "", ...attrs] = buf
      .subarray(i + 4, i + len)
      .toString()
      .trimEnd()
      .split(" ");
    i += len;
    const peeled = attrs.find((a) => a.startsWith("peeled:"))?.slice(7);
    if (name === "HEAD")
      head = {
        sha,
        ...(attrs.find((a) => a.startsWith("symref-target:"))
          ? { target: attrs.find((a) => a.startsWith("symref-target:"))!.slice(14) }
          : {}),
      };
    else refs.set(name, peeled ?? sha);
  }
  if (!ref) {
    if (!head) throw new Error("Repository has no HEAD");
    return { sha: head.sha, ref: head.target?.replace(/^refs\/heads\//, "") ?? "HEAD" };
  }
  const sha = refs.get(`refs/heads/${ref}`) ?? refs.get(`refs/tags/${ref}`);
  if (!sha) throw new Error(`Ref "${ref}" not found in ${owner}/${repo}`);
  return { sha, ref };
}

/** Downloads and extracts a codeload tarball into `dir` (cached when `dir` already exists). */
export async function downloadTarball(
  owner: string,
  repo: string,
  sha: string,
  dir: string,
): Promise<string> {
  if (existsSync(path.join(dir, ".repomind-complete"))) return dir;
  mkdirSync(dir, { recursive: true });
  const res = await fetch(`https://codeload.github.com/${owner}/${repo}/tar.gz/${sha}`);
  if (!res.ok || !res.body) throw new Error(`Tarball download failed with HTTP ${res.status}`);
  await new Promise<void>((resolve, reject) => {
    // --no-same-owner/--no-same-permissions: never trust archive metadata; -P is not passed, so absolute paths are stripped.
    const tar = spawn(
      "tar",
      ["-xz", "--strip-components=1", "--no-same-owner", "--no-same-permissions", "-C", dir],
      { stdio: ["pipe", "ignore", "inherit"] },
    );
    Readable.fromWeb(res.body as ReadableStream).pipe(tar.stdin);
    tar.on("error", reject);
    tar.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`tar exited with ${code}`))));
  });
  const { writeFileSync } = await import("node:fs");
  writeFileSync(path.join(dir, ".repomind-complete"), sha);
  return dir;
}

export function tempDir(prefix: string): string {
  return mkdtempSync(path.join(tmpdir(), prefix));
}
