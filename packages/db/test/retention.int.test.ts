import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { enqueue, enqueueOnce } from "../src/queue";
import { deleteSnapshotRows, listExpiredSnapshots, purgeOldRows } from "../src/retention";
import { describeDb, sha, useTestDatabase } from "./db";

/** RM-0508: exactly the right rows expire (05 §5.1). */

describeDb("retention (Postgres)", () => {
  const t = useTestDatabase();
  const q = async <T>(query: ReturnType<typeof sql>) => [...((await t.handle.db.execute(query)) as unknown as T[])];

  it("keeps the newest 5 ready snapshots, pinned ones and the latest; drops old failures", async () => {
    const [repo] = await q<{ id: string }>(sql`insert into repositories (owner, name, is_private) values ('ret', 'r', true) returning id`);
    const id = repo!.id;
    // 8 ready snapshots, one a day; #1 (the oldest) pinned, #2 is the repository's latest.
    for (let i = 1; i <= 8; i++)
      await q(sql`insert into snapshots (repository_id, commit_sha, engine_compat, status, finished_at, pinned, artifact_key)
                  values (${id}, ${sha(`r${i}`)}, 2, 'ready', now() - (${10 - i} * interval '1 day'), ${i === 1}, ${`g/2/r${id}/${sha(`r${i}`)}.json`})`);
    await q(sql`update repositories set latest_snapshot_id = (select id from snapshots where commit_sha = ${sha("r2")}) where id = ${id}`);
    await q(sql`insert into snapshots (repository_id, commit_sha, engine_compat, status, error_code, finished_at) values
                (${id}, ${sha("f-old")}, 2, 'failed', 'REPO_TOO_LARGE', now() - interval '31 days'),
                (${id}, ${sha("f-new")}, 2, 'failed', 'REPO_TOO_LARGE', now() - interval '29 days'),
                (${id}, ${sha("queued")}, 2, 'queued', null, null)`);

    const expired = await listExpiredSnapshots(t.handle.db);
    const shas = await q<{ id: string; commit_sha: string }>(sql`select id, commit_sha from snapshots`);
    const name = (sid: string) => shas.find((s) => s.id === sid)!.commit_sha;
    // Ready: r8..r4 are the newest five; r3 expires; r2 is latest; r1 is pinned.
    expect(expired.map((e) => name(e.id)).sort()).toEqual([sha("f-old"), sha("r3")].sort());
    expect(expired.find((e) => name(e.id) === sha("r3"))).toMatchObject({ isPrivate: true, artifactKey: expect.stringContaining("g/2/") });

    expect(await deleteSnapshotRows(t.handle.db, expired.map((e) => e.id))).toBe(2);
    expect(await listExpiredSnapshots(t.handle.db)).toEqual([]);
  });

  it("purges finished jobs, deliveries and audit entries past retention", async () => {
    const { db } = t.handle;
    await q(sql`delete from jobs`);
    await q(sql`insert into jobs (kind, payload, status, finished_at) values
                ('cleanup', '{}', 'succeeded', now() - interval '31 days'),
                ('cleanup', '{}', 'failed', now() - interval '29 days')`);
    await enqueue(db, { kind: "cleanup", payload: { day: "2026-01-01" } });
    await q(sql`insert into webhook_deliveries (delivery_id, event, status, received_at) values
                ('old', 'push', 'processed', now() - interval '31 days'), ('new', 'push', 'processed', now())`);
    await q(sql`insert into audit_log (action, created_at) values ('x', now() - interval '366 days'), ('y', now())`);
    expect(await purgeOldRows(db)).toEqual({ jobs: 1, webhookDeliveries: 1, auditLog: 1 });
    expect(await purgeOldRows(db)).toEqual({ jobs: 0, webhookDeliveries: 0, auditLog: 0 });
  });

  it("enqueues scheduler jobs once per key, even after they finish", async () => {
    const { db } = t.handle;
    const first = await enqueueOnce(db, { kind: "cleanup", payload: { day: "2026-02-02" } });
    expect(first).not.toBeNull();
    await q(sql`update jobs set status = 'succeeded', finished_at = now() where id = ${first!.id}`);
    expect(await enqueueOnce(db, { kind: "cleanup", payload: { day: "2026-02-02" } })).toBeNull();
    expect(await enqueueOnce(db, { kind: "cleanup", payload: { day: "2026-02-03" } })).not.toBeNull();
  });
});
