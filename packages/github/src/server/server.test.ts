import { generateKeyPairSync, createVerify } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  createAppJwt,
  createInstallationTokenProvider,
  decodePktLines,
  getPullRequest,
  getRepository,
  GitHubError,
  lsRefsRequestBody,
  normalizePrivateKey,
  parseLsRefs,
  pktLine,
  resolveRef,
  tarballUrl,
} from "./index";

interface LsFixture { owner: string; repo: string; prefixes: string[]; status: number; body: string }
const fixture = (name: string): LsFixture =>
  JSON.parse(readFileSync(new URL(`../../test/fixtures/${name}.json`, import.meta.url), "utf8")) as LsFixture;
const FIXTURES = ["lsrefs-next-head", "lsrefs-next-canary-v15", "lsrefs-vscode-release", "lsrefs-commander-v12", "lsrefs-missing"].map(fixture);

/** Answers ls-refs from recorded fixtures, keyed by repo and the requested prefixes. */
function recordedFetch(rest: Record<string, () => Response> = {}): typeof fetch & { calls: string[] } {
  const calls: string[] = [];
  const fn = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith("https://github.com/")) {
      const prefixes = decodePktLines(Buffer.from(String(init?.body)))
        .flatMap((p) => (p.type === "data" && p.text.startsWith("ref-prefix ") ? [p.text.slice(11)] : []));
      const hit = FIXTURES.find(
        (f) => u.includes(`/${f.owner}/${f.repo}.git/`) && prefixes.every((p) => f.prefixes.includes(p)),
      );
      if (!hit) throw new Error(`No fixture for ${u} ${prefixes.join(",")}`);
      return new Response(Buffer.from(hit.body, "base64"), { status: hit.status });
    }
    const handler = Object.entries(rest).find(([k]) => u.endsWith(k))?.[1];
    if (!handler) throw new Error(`Unexpected request ${u}`);
    return handler();
  }) as typeof fetch & { calls: string[] };
  fn.calls = calls;
  return fn;
}

describe("pkt-line", () => {
  it("round-trips data, flush and delim packets", () => {
    const encoded = pktLine("command=ls-refs\n") + "0001" + pktLine("peel\n") + "0000";
    expect(decodePktLines(Buffer.from(encoded))).toEqual([
      { type: "data", text: "command=ls-refs" },
      { type: "delim" },
      { type: "data", text: "peel" },
      { type: "flush" },
    ]);
    expect(pktLine("a\n")).toBe("0006a\n");
  });
  it("rejects malformed framing", () => {
    expect(() => decodePktLines(Buffer.from("zz12abc"))).toThrow();
    expect(() => decodePktLines(Buffer.from("0010abc"))).toThrow(/Truncated/);
  });
  it("builds the request from 05 §10.3", () => {
    const body = lsRefsRequestBody(["HEAD"]);
    expect(body.startsWith("0014command=ls-refs\n")).toBe(true);
    expect(body).toContain("0001");
    expect(body).toContain("000csymrefs\n0009peel\n0014ref-prefix HEAD\n0000");
  });
});

describe("ls-refs on recorded responses", () => {
  it("parses HEAD with its symref target", () => {
    const refs = parseLsRefs(Buffer.from(fixture("lsrefs-next-head").body, "base64"));
    expect(refs).toHaveLength(1);
    expect(refs[0]).toMatchObject({ name: "HEAD", symrefTarget: "refs/heads/canary" });
    expect(refs[0]!.oid).toMatch(/^[0-9a-f]{40}$/);
  });
  it("parses peeled annotated tags", () => {
    const refs = parseLsRefs(Buffer.from(fixture("lsrefs-commander-v12").body, "base64"));
    expect(refs.find((r) => r.name === "refs/tags/v12.0.0-0")!.peeled).toMatch(/^[0-9a-f]{40}$/);
  });
});

describe("resolveRef (05 §10.3)", () => {
  it("resolves the default branch of vercel/next.js", async () => {
    const r = await resolveRef({ owner: "vercel", repo: "next.js", fetch: recordedFetch() });
    expect(r).toMatchObject({ kind: "default", ref: "HEAD", defaultBranch: "canary", path: "" });
  });

  it("picks the exact ref among prefix matches (v15.0.0, not v15.0.0-canary.*)", async () => {
    const f = fixture("lsrefs-next-canary-v15");
    const all = parseLsRefs(Buffer.from(f.body, "base64"));
    expect(all.length).toBeGreaterThan(100);
    const exact = all.find((x) => x.name === "refs/tags/v15.0.0")!;
    const r = await resolveRef({ owner: "vercel", repo: "next.js", refAndPath: "v15.0.0/packages/next", fetch: recordedFetch() });
    expect(r).toMatchObject({ kind: "tag", name: "v15.0.0", path: "packages/next", commitSha: exact.peeled ?? exact.oid });
  });

  it("matches the longest slash ref and keeps the rest as the path", async () => {
    const r = await resolveRef({ owner: "microsoft", repo: "vscode", refAndPath: "release/1.100/src/vs/", fetch: recordedFetch() });
    expect(r).toMatchObject({ kind: "branch", ref: "refs/heads/release/1.100", name: "release/1.100", path: "src/vs" });
  });

  it("uses peeled commits for annotated tags", async () => {
    const f = parseLsRefs(Buffer.from(fixture("lsrefs-commander-v12").body, "base64"));
    const tag = f.find((x) => x.name === "refs/tags/v12.0.0")!;
    const r = await resolveRef({ owner: "tj", repo: "commander.js", refAndPath: "v12.0.0", fetch: recordedFetch() });
    expect(r.commitSha).toBe(tag.peeled ?? tag.oid);
  });

  it("uses full SHAs directly, without a request", async () => {
    const f = recordedFetch();
    const sha = "0123456789abcdef0123456789abcdef01234567";
    expect(await resolveRef({ owner: "a", repo: "b", refAndPath: `${sha}/src`, fetch: f })).toMatchObject({ commitSha: sha, path: "src", kind: "commit" });
    expect(f.calls).toHaveLength(0);
  });

  it("expands short SHAs over REST", async () => {
    const full = "b21ccf2babd93895829ae67b865011a323bce0b8";
    const f = recordedFetch({ "/repos/vercel/next.js/commits/b21ccf2": () => new Response(full) });
    // ls-refs for an unknown prefix answers an empty list: reuse the vscode fixture shape via a custom fetch.
    const wrapped = (async (url: string | URL, init?: RequestInit) =>
      String(url).startsWith("https://github.com/") ? new Response("0000") : f(url, init)) as typeof fetch;
    expect(await resolveRef({ owner: "vercel", repo: "next.js", refAndPath: "b21ccf2", fetch: wrapped })).toMatchObject({ commitSha: full, kind: "commit" });
  });

  it("maps a missing (or private) repository's 401 to REPO_NOT_FOUND", async () => {
    await expect(resolveRef({ owner: "repomind-test", repo: "does-not-exist-4242", fetch: recordedFetch() })).rejects.toMatchObject({
      code: "REPO_NOT_FOUND",
    });
  });

  it("reports unknown refs as REF_NOT_FOUND", async () => {
    const empty = (async () => new Response("0000")) as unknown as typeof fetch;
    await expect(resolveRef({ owner: "a", repo: "b", refAndPath: "nope/x", fetch: empty })).rejects.toMatchObject({ code: "REF_NOT_FOUND" });
  });

  it("falls back to REST when ls-refs times out (huge repos)", async () => {
    const sha = "1111111111111111111111111111111111111111";
    const f = (async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.startsWith("https://github.com/"))
        return new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
      if (u.endsWith("/repos/torvalds/linux")) return Response.json({ id: 1, name: "linux", owner: { login: "torvalds" }, private: false, default_branch: "master" });
      if (u.endsWith("/repos/torvalds/linux/commits/master")) return new Response(sha);
      if (u.endsWith("/repos/torvalds/linux/commits/v6.9")) return new Response(sha);
      return new Response("", { status: 422 });
    }) as typeof fetch;
    expect(await resolveRef({ owner: "torvalds", repo: "linux", fetch: f, timeoutMs: 20 })).toMatchObject({ commitSha: sha, defaultBranch: "master" });
    expect(await resolveRef({ owner: "torvalds", repo: "linux", refAndPath: "v6.9/kernel", fetch: f, timeoutMs: 20 })).toMatchObject({
      commitSha: sha,
      name: "v6.9",
      path: "kernel",
    });
  });

  it("refuses names that could escape the URL", async () => {
    await expect(resolveRef({ owner: "..", repo: "x", fetch: recordedFetch() })).rejects.toBeInstanceOf(GitHubError);
    await expect(resolveRef({ owner: "a/b", repo: "x", fetch: recordedFetch() })).rejects.toBeInstanceOf(GitHubError);
  });
});

describe("repository metadata (RM-0503)", () => {
  const rec = JSON.parse(readFileSync(new URL("../../test/fixtures/rest-hono.json", import.meta.url), "utf8")) as {
    etag: string;
    body: Record<string, unknown>;
  };
  const respond = (res: () => Response) => (async () => res()) as unknown as typeof fetch;

  it("maps a 200 and keeps the ETag", async () => {
    const out = await getRepository("honojs", "hono", { fetch: respond(() => Response.json(rec.body, { headers: { etag: rec.etag } })) });
    if (out.status !== "ok") throw new Error("expected ok");
    expect(out.etag).toBe(rec.etag);
    expect(out.moved).toBe(false);
    expect(out.repository).toMatchObject({ owner: "honojs", name: "hono", isPrivate: false, defaultBranch: "main" });
    expect(out.repository.githubRepoId).toBe(rec.body.id);
  });

  it("sends If-None-Match and reports 304 as not modified", async () => {
    let sent: string | null = null;
    const f = (async (_: unknown, init?: RequestInit) => {
      sent = (init?.headers as Record<string, string>)["If-None-Match"] ?? null;
      return new Response(null, { status: 304 });
    }) as unknown as typeof fetch;
    expect(await getRepository("honojs", "hono", { fetch: f, etag: rec.etag })).toEqual({ status: "not_modified" });
    expect(sent).toBe(rec.etag);
  });

  it("follows renames (301) and flags them as moved", async () => {
    const out = await getRepository("zeit", "next.js", {
      fetch: respond(() => Response.json({ id: 70107786, name: "next.js", owner: { login: "vercel" }, private: false })),
    });
    expect(out).toMatchObject({ status: "ok", moved: true, repository: { owner: "vercel", githubRepoId: 70107786 } });
  });

  it("maps 404 to REPO_NOT_FOUND and rate limits to RATE_LIMITED with a wait", async () => {
    await expect(getRepository("a", "b", { fetch: respond(() => new Response("", { status: 404 })) })).rejects.toMatchObject({ code: "REPO_NOT_FOUND" });
    await expect(
      getRepository("a", "b", { fetch: respond(() => new Response("", { status: 403, headers: { "x-ratelimit-remaining": "0", "retry-after": "42" } })) }),
    ).rejects.toMatchObject({ code: "RATE_LIMITED", retryAfterMs: 42_000 });
    await expect(getRepository("a", "b", { fetch: respond(() => new Response("", { status: 429 })) })).rejects.toMatchObject({ code: "RATE_LIMITED" });
    await expect(getRepository("a", "b", { fetch: respond(() => new Response("", { status: 502 })) })).rejects.toMatchObject({
      code: "UPSTREAM_UNAVAILABLE",
    });
  });

  it("builds tarball URLs: codeload for public, the API for private", () => {
    const sha = "a".repeat(40);
    expect(tarballUrl({ owner: "o", repo: "r", commitSha: sha, private: false })).toBe(`https://codeload.github.com/o/r/tar.gz/${sha}`);
    expect(tarballUrl({ owner: "o", repo: "r", commitSha: sha, private: true })).toBe(`https://api.github.com/repos/o/r/tarball/${sha}`);
  });
});

describe("GitHub App auth", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs1", format: "pem" }).toString();

  it("signs an RS256 JWT GitHub accepts (iss, back-dated iat, < 10 min)", () => {
    const now = Date.UTC(2026, 0, 1);
    const jwt = createAppJwt(123, pem.replace(/\n/g, "\\n"), now);
    const [h, p, s] = jwt.split(".");
    const payload = JSON.parse(Buffer.from(p!, "base64url").toString()) as { iat: number; exp: number; iss: string };
    expect(payload.iss).toBe("123");
    expect(payload.iat).toBe(now / 1000 - 60);
    expect(payload.exp - payload.iat).toBeLessThanOrEqual(600);
    const verify = createVerify("RSA-SHA256");
    verify.update(`${h}.${p}`);
    expect(verify.verify(publicKey, Buffer.from(s!, "base64url"))).toBe(true);
    expect(normalizePrivateKey("a\\nb")).toBe("a\nb");
  });

  it("caches installation tokens until shortly before they expire", async () => {
    let calls = 0;
    const f = (async () => {
      calls++;
      return Response.json({ token: `t${calls}`, expires_at: new Date(Date.now() + 3600_000).toISOString() });
    }) as unknown as typeof fetch;
    const provider = createInstallationTokenProvider({ appId: 1, privateKey: pem, fetch: f });
    expect(await provider.getToken(9)).toBe("t1");
    expect(await provider.getToken(9)).toBe("t1");
    expect(calls).toBe(1);
  });
});

describe("pull requests (RM-1204)", () => {
  const BASE = "a".repeat(40);
  const HEAD = "b".repeat(40);
  const MERGE = "c".repeat(40);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const pull = (over: Record<string, unknown> = {}) => ({
    number: 7,
    title: "Add <b>things</b>",
    state: "closed",
    merged_at: "2026-12-01T00:00:00Z",
    draft: false,
    user: { login: "someone" },
    base: { label: "acme:main", sha: BASE, repo: { full_name: "acme/widgets" } },
    head: { label: "fork:feature", sha: HEAD, repo: { full_name: "fork/widgets" } },
    ...over,
  });
  const fake = (routes: Record<string, () => Response>) => {
    const calls: string[] = [];
    const fn = (async (url: string | URL) => {
      const u = String(url).replace("https://api.github.com", "");
      calls.push(u);
      const hit = Object.entries(routes).find(([k]) => u.startsWith(k));
      return hit ? hit[1]() : new Response("{}", { status: 404 });
    }) as typeof fetch;
    return Object.assign(fn, { calls });
  };

  it("returns both sides and the merge base", async () => {
    const f = fake({ "/repos/acme/widgets/pulls/7": () => json(pull()), [`/repos/acme/widgets/compare/${BASE}...${HEAD}`]: () => json({ merge_base_commit: { sha: MERGE } }) });
    expect(await getPullRequest("acme", "widgets", 7, { fetch: f })).toEqual({
      number: 7,
      title: "Add <b>things</b>",
      state: "merged",
      draft: false,
      author: "someone",
      baseLabel: "acme:main",
      headLabel: "fork:feature",
      headSha: HEAD,
      mergeBaseSha: MERGE,
      sameRepository: false,
    });
  });

  it("tells a missing pull request from a missing repository", async () => {
    const missingPr = fake({ "/repos/acme/widgets/pulls/": () => json({}, 404), "/repos/acme/widgets": () => json({ id: 1 }) });
    await expect(getPullRequest("acme", "widgets", 9, { fetch: missingPr })).rejects.toMatchObject({ code: "REF_NOT_FOUND" });
    const missingRepo = fake({});
    await expect(getPullRequest("acme", "nope", 9, { fetch: missingRepo })).rejects.toMatchObject({ code: "REPO_NOT_FOUND" });
  });

  it("refuses bad numbers without a request, and reports a vanished head", async () => {
    const f = fake({});
    await expect(getPullRequest("acme", "widgets", 0, { fetch: f })).rejects.toMatchObject({ code: "REF_NOT_FOUND" });
    expect(f.calls).toEqual([]);
    const gone = fake({ "/repos/acme/widgets/pulls/7": () => json(pull({ state: "open", merged_at: null })), "/repos/acme/widgets/compare/": () => json({}, 404) });
    await expect(getPullRequest("acme", "widgets", 7, { fetch: gone })).rejects.toMatchObject({ code: "REF_NOT_FOUND" });
  });
});
