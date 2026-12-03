/**
 * Server-side PostHog capture (RM-0614, 05 §18). Fire-and-forget: analytics never fails a request.
 * Callers pass a repo only when it is public.
 */
export function captureServer(event: "analysis_requested" | "analysis_finished" | "signed_up" | "signed_in" | "account_deleted", properties: Record<string, unknown>): void {
  const key = process.env.POSTHOG_KEY ?? process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key) return;
  const host = process.env.POSTHOG_HOST ?? process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://eu.i.posthog.com";
  void fetch(`${host}/i/v0/e/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ api_key: key, event, distinct_id: "server", properties: { ...properties, $process_person_profile: false } }),
    signal: AbortSignal.timeout(2000),
  }).catch(() => {});
}
