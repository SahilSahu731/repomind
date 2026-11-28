/** Resolve a website or extension return path against the website's origin. */
export function getCallbackPath(value: string | null, origin: string): string {
  const fallback = "/user/dashboard";
  if (!value || value.startsWith("//") || value.includes("\\")) return fallback;
  if (!value.startsWith("/") && !/^https?:\/\//i.test(value)) return fallback;

  try {
    const target = new URL(value, origin);
    if (target.origin !== origin || target.username || target.password ||
        target.pathname.startsWith("//") || target.pathname === "/login") {
      return fallback;
    }
    return target.pathname + target.search + target.hash;
  } catch {
    return fallback;
  }
}
