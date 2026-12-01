import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import type { RepoGraph } from "@repomind/core";
import {
  createArtifactStore,
  ArtifactNotFoundError,
  type ArtifactStore,
  type PutGraphOptions,
  type Visibility,
} from "@repomind/storage";
import { pino } from "pino";
import { makeTarGz, type TarEntry } from "./tarball";

export const silentLog = pino({ level: process.env.TEST_LOG_LEVEL ?? "silent" });

/** The analyzer child from source, through tsx (production forks dist/analyzer.js). */
export const analyzerChild = {
  childPath: fileURLToPath(new URL("../src/analyzer/child.ts", import.meta.url)),
  execArgv: ["--import", "tsx"],
};

/** An ArtifactStore in memory, or MinIO when TEST_S3_ENDPOINT is set. */
export function testStore(): ArtifactStore & { objects: Map<string, { gz: Buffer; o: PutGraphOptions }> } {
  const objects = new Map<string, { gz: Buffer; o: PutGraphOptions }>();
  const id = (key: string, v: Visibility) => `${v}:${key}`;
  return {
    objects,
    async putGraph(key, gz, o) {
      objects.set(id(key, o.visibility), { gz, o });
    },
    async getGraph(key, v) {
      const hit = objects.get(id(key, v));
      if (!hit) throw new ArtifactNotFoundError(key);
      return JSON.parse(gunzipSync(hit.gz).toString()) as RepoGraph;
    },
    publicUrl: (key) => `https://cdn.test/${key}`,
    signedUrl: async (key) => `https://signed.test/${key}`,
    async delete(key, v) {
      if (!objects.delete(id(key, v))) throw new ArtifactNotFoundError(key);
    },
  };
}

export { createArtifactStore };

/** A small TypeScript project as GitHub would tar it (`owner-repo-sha/` prefix). */
export function projectTarball(top = "acme-widgets-0123456", extra: TarEntry[] = []): Buffer {
  return makeTarGz([
    { path: `${top}/`, type: "dir" },
    { path: `${top}/package.json`, body: JSON.stringify({ name: "widgets", main: "src/index.ts", dependencies: { zod: "^4" } }) },
    { path: `${top}/tsconfig.json`, body: JSON.stringify({ compilerOptions: { strict: true } }) },
    { path: `${top}/src/index.ts`, body: 'import { a } from "./a";\nimport { b } from "./lib/b";\nexport const x = a + b;\n' },
    { path: `${top}/src/a.ts`, body: 'import { b } from "./lib/b";\nexport const a = b + 1;\n' },
    { path: `${top}/src/lib/b.ts`, body: 'import { z } from "zod";\nexport const b = z.number().parse(1);\n' },
    ...extra,
  ]);
}

export interface FakeGitHub {
  fetch: typeof fetch;
  requests: Array<{ url: string; auth: string | null }>;
  revalidations: Array<{ auth: string | null; body: unknown }>;
}

/** Serves tarballs from codeload/API URLs and records revalidation calls. */
export function fakeGitHub(tarballs: Record<string, Buffer | number>): FakeGitHub {
  const requests: FakeGitHub["requests"] = [];
  const revalidations: FakeGitHub["revalidations"] = [];
  const fn = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const auth = new Headers(init?.headers).get("authorization");
    if (url.endsWith("/api/internal/revalidate")) {
      revalidations.push({ auth, body: JSON.parse(String(init?.body)) });
      return new Response(null, { status: 204 });
    }
    requests.push({ url, auth });
    const hit = Object.entries(tarballs).find(([k]) => url.includes(k))?.[1];
    if (hit === undefined) return new Response("Not Found", { status: 404 });
    if (typeof hit === "number") return new Response(null, { status: hit });
    return new Response(new Uint8Array(hit), { headers: { "content-length": String(hit.length) } });
  }) as typeof fetch;
  return { fetch: fn, requests, revalidations };
}
