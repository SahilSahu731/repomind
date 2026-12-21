import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { fsArtifactPath, fsStoreDirFromEnv } from "@repomind/storage";

/**
 * Local development only: serves public graphs written by the worker's disk store
 * (`ARTIFACT_STORE_DIR`), standing in for the CDN. 404 everywhere else, including production.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ key: string[] }> }) {
  let dir: string | null;
  try {
    dir = process.env.NODE_ENV === "production" ? null : fsStoreDirFromEnv();
  } catch {
    dir = null;
  }
  if (!dir) return new Response("Not found", { status: 404 });

  const key = (await ctx.params).key.join("/");
  let bytes: Buffer;
  try {
    bytes = await readFile(fsArtifactPath(dir, key, "public")); // throws on keys it didn't produce
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const json = bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes;
  return new Response(new Uint8Array(json), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
