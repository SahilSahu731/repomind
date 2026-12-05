/** `analysis_finished` (RM-0614, 05 §18). Fire-and-forget; private repos send no names. */
export function captureFinished(
  repo: { owner: string; name: string; isPrivate: boolean },
  props: { status: "ready" | "failed"; code?: string; files?: number; ms: number },
): void {
  const key = process.env.POSTHOG_KEY;
  if (!key) return;
  const host = process.env.POSTHOG_HOST ?? "https://eu.i.posthog.com";
  const properties: Record<string, unknown> = { ...props, private: repo.isPrivate, $process_person_profile: false };
  if (!repo.isPrivate) properties.repo = `${repo.owner}/${repo.name}`;
  void fetch(`${host}/i/v0/e/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ api_key: key, event: "analysis_finished", distinct_id: "worker", properties }),
    signal: AbortSignal.timeout(2000),
  }).catch(() => {});
}
