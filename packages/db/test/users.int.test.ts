import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { claim } from "../src/queue";
import { getUserById, getUserTokens, purgeUser, requestAccountDeletion, saveUserTokens, upsertUserFromGitHub } from "../src/users";
import { describeDb, useTestDatabase } from "./db";

/** RM-0701 and RM-0705: sign-in upsert, tokens, and account deletion end to end. */

describeDb("users (Postgres)", () => {
  const t = useTestDatabase();
  const profile = { githubUserId: 4242, login: "octo", name: "Octo", avatarUrl: null, email: null };

  it("creates a user on first sign-in and updates them on the next", async () => {
    const first = await upsertUserFromGitHub(t.handle.db, profile);
    expect(first.created).toBe(true);
    const again = await upsertUserFromGitHub(t.handle.db, { ...profile, login: "octo-renamed" });
    expect(again.created).toBe(false);
    expect(again.user.id).toBe(first.user.id);
    expect(again.user.login).toBe("octo-renamed");
  });

  it("deletion drops tokens, schedules a purge, and the purge removes every row", async () => {
    const { user } = await upsertUserFromGitHub(t.handle.db, { ...profile, githubUserId: 5151 });
    await saveUserTokens(t.handle.db, user.id, { accessTokenCiphertext: "c", accessTokenExpiresAt: null, refreshTokenCiphertext: null, refreshTokenExpiresAt: null });
    expect(await requestAccountDeletion(t.handle.db, user.id, { purgeAfter: new Date() })).toBe(true);
    expect(await requestAccountDeletion(t.handle.db, user.id)).toBe(false);
    expect(await getUserTokens(t.handle.db, user.id)).toBeNull();
    const job = await claim(t.handle.db, "test-worker", ["user_purge"]);
    expect(job?.payload).toEqual({ userId: user.id });
    expect(await purgeUser(t.handle.db, user.id)).toBe("purged");
    expect(await purgeUser(t.handle.db, user.id)).toBe("gone");
    expect(await getUserById(t.handle.db, user.id)).toBeNull();
    const audit = [...((await t.handle.db.execute(sql`select action from audit_log where target_id = ${user.id} order by id`)) as unknown as Array<{ action: string }>)];
    expect(audit.map((a) => a.action)).toEqual(["account.delete_requested", "account.purged"]);
  });

  it("signing in again after deletion creates a fresh account", async () => {
    const { user } = await upsertUserFromGitHub(t.handle.db, { ...profile, githubUserId: 6161 });
    await requestAccountDeletion(t.handle.db, user.id);
    const back = await upsertUserFromGitHub(t.handle.db, { ...profile, githubUserId: 6161 });
    expect(back.created).toBe(true);
    expect(back.user.id).not.toBe(user.id);
    expect(back.user.deletedAt).toBeNull();
  });

  it("never purges a user who isn't deleted", async () => {
    const { user } = await upsertUserFromGitHub(t.handle.db, { ...profile, githubUserId: 7171 });
    expect(await purgeUser(t.handle.db, user.id)).toBe("not_deleted");
  });
});
