import "server-only";

/**
 * Server-only GitHub access: App JWTs, installation tokens, REST with ETags,
 * webhook signatures, and `lsRefs()` (05 §10.3, §11). Ported from apps/web in S10.
 */
export const GITHUB_API_BASE = "https://api.github.com";
