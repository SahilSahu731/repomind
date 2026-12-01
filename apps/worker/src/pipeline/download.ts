import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { Readable, Transform } from "node:stream";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { pipeline } from "node:stream/promises";
import { JobError } from "../runtime/errors";

/** Step 3 of the snapshot job (05 §7.2, RM-0504): stream a tarball to disk with a byte cap and a timeout. */

export interface DownloadOptions {
  url: string;
  dest: string;
  maxBytes: number;
  /** Installation token for the API tarball of a private repository. */
  token?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetch?: typeof fetch;
}

export async function downloadTarball(o: DownloadOptions): Promise<{ bytes: number }> {
  const timeout = AbortSignal.timeout(o.timeoutMs ?? 60_000);
  const signal = o.signal ? AbortSignal.any([o.signal, timeout]) : timeout;
  const headers: Record<string, string> = { "User-Agent": "repomind", Accept: "application/octet-stream" };
  if (o.token) headers.Authorization = `Bearer ${o.token}`;

  let res: Response;
  try {
    res = await (o.fetch ?? fetch)(o.url, { headers, signal, redirect: "follow" });
  } catch (error) {
    if (o.signal?.aborted) throw error;
    throw new JobError("UPSTREAM_UNAVAILABLE", timeout.aborted ? "Download timed out" : `Download failed: ${(error as Error).message}`);
  }
  if (res.status === 404 || res.status === 401 || res.status === 403 || res.status === 451)
    throw new JobError("REPO_NOT_FOUND", `Tarball not available (${res.status})`, { permanent: true });
  if (!res.ok || !res.body) throw new JobError("UPSTREAM_UNAVAILABLE", `Tarball download answered ${res.status}`);

  const tooLarge = () =>
    new JobError("REPO_TOO_LARGE", `Tarball is larger than ${Math.round(o.maxBytes / 2 ** 20)} MB`, { permanent: true });
  const declared = Number(res.headers.get("content-length") ?? NaN);
  if (Number.isFinite(declared) && declared > o.maxBytes) {
    await res.body.cancel().catch(() => undefined);
    throw tooLarge();
  }

  let bytes = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      bytes += chunk.length;
      if (bytes > o.maxBytes) cb(tooLarge());
      else cb(null, chunk);
    },
  });
  await mkdir(dirname(o.dest), { recursive: true });
  try {
    await pipeline(Readable.fromWeb(res.body as WebReadableStream), counter, createWriteStream(o.dest, { mode: 0o600 }), {
      signal,
    });
  } catch (error) {
    if (error instanceof JobError) throw error;
    if (o.signal?.aborted) throw error;
    throw new JobError("UPSTREAM_UNAVAILABLE", timeout.aborted ? "Download timed out" : `Download failed: ${(error as Error).message}`);
  }
  return { bytes };
}
