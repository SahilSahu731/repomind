-- RM-0510 · Operational views for /api/health, alerts, and ad-hoc queries (08 §5).

CREATE VIEW v_queue_depth AS
SELECT
  kind,
  count(*) FILTER (WHERE status = 'queued' AND run_after <= now())::int AS ready,
  count(*) FILTER (WHERE status = 'queued' AND run_after > now())::int AS delayed,
  count(*) FILTER (WHERE status = 'running')::int AS running,
  coalesce(extract(epoch FROM now() - min(run_after) FILTER (WHERE status = 'queued' AND run_after <= now())), 0)::int
    AS oldest_ready_seconds
FROM jobs
WHERE status IN ('queued', 'running')
GROUP BY kind;
--> statement-breakpoint
-- Last 24 h of finished jobs: wait = queued → last claim, run = last claim → finish (seconds).
CREATE VIEW v_job_durations_24h AS
SELECT
  kind,
  status,
  count(*)::int AS jobs,
  round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM finished_at - locked_at))::numeric, 2)::float8 AS run_p50_s,
  round(percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM finished_at - locked_at))::numeric, 2)::float8 AS run_p95_s,
  round(max(extract(epoch FROM finished_at - locked_at))::numeric, 2)::float8 AS run_max_s,
  round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM locked_at - created_at))::numeric, 2)::float8 AS wait_p50_s,
  round(percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM locked_at - created_at))::numeric, 2)::float8 AS wait_p95_s
FROM jobs
WHERE finished_at > now() - interval '24 hours' AND locked_at IS NOT NULL
GROUP BY kind, status;
--> statement-breakpoint
CREATE VIEW v_snapshot_outcomes_24h AS
SELECT
  status,
  coalesce(error_code, '') AS error_code,
  count(*)::int AS snapshots
FROM snapshots
WHERE finished_at > now() - interval '24 hours'
GROUP BY status, coalesce(error_code, '');
