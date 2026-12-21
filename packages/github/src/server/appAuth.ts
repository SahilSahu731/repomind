import { createSign } from "node:crypto";
import { GitHubError } from "./errors";
import { GITHUB_API_BASE } from "./rest";

/** GitHub App authentication: a short JWT signed with the App's key, exchanged for installation tokens. */

/** Accepts PEM with real newlines or `\n` escapes (env vars, 05 §19). */
export function normalizePrivateKey(pem: string): string {
  return pem.includes("\\n") ? pem.replace(/\\n/g, "\n") : pem;
}

const b64url = (input: string | Buffer) => Buffer.from(input).toString("base64url");

/** An App JWT, valid ~9 minutes (GitHub's limit is 10), back-dated 60 s for clock drift. */
export function createAppJwt(appId: string | number, privateKey: string, now = Date.now()): string {
  const iat = Math.floor(now / 1000) - 60;
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = b64url(JSON.stringify({ iat, exp: iat + 600 - 60, iss: String(appId) }));
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${payload}`);
  return `${header}.${payload}.${b64url(signer.sign(normalizePrivateKey(privateKey)))}`;
}

export interface InstallationTokenProvider {
  /** A token for the installation, cached until 5 minutes before it expires. */
  getToken(installationId: number): Promise<string>;
}

export function createInstallationTokenProvider(input: {
  appId: string | number;
  privateKey: string;
  fetch?: typeof fetch;
  baseUrl?: string;
}): InstallationTokenProvider {
  const cache = new Map<number, { token: string; expiresAt: number }>();
  const doFetch = input.fetch ?? fetch;
  return {
    async getToken(installationId) {
      const hit = cache.get(installationId);
      if (hit && hit.expiresAt - 5 * 60_000 > Date.now()) return hit.token;
      const res = await doFetch(`${input.baseUrl ?? GITHUB_API_BASE}/app/installations/${installationId}/access_tokens`, {
        method: "POST",
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${createAppJwt(input.appId, input.privateKey)}`,
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "repomind",
        },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status === 404) throw new GitHubError("REPO_NOT_FOUND", `Installation ${installationId} not found`, 404);
      if (!res.ok) throw new GitHubError("UPSTREAM_UNAVAILABLE", `Installation token request failed (${res.status})`, res.status);
      const body = (await res.json()) as { token: string; expires_at: string };
      cache.set(installationId, { token: body.token, expiresAt: Date.parse(body.expires_at) });
      return body.token;
    },
  };
}
