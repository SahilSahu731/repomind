import { and, eq, isNotNull, isNull } from "drizzle-orm";
import type { Db, Executor } from "./client";
import { enqueue } from "./queue";
import { auditLog, userGithubTokens, users } from "./schema/core";

/** Users, their encrypted GitHub tokens, and account deletion (05 §5.1, RM-0701, RM-0705). */

export type User = typeof users.$inferSelect;
export type UserTokens = typeof userGithubTokens.$inferSelect;

export interface GitHubProfileInput {
  githubUserId: number;
  login: string;
  name: string | null;
  avatarUrl: string | null;
  email: string | null;
}

/** Days between "Delete account" and the purge (07 §5.2). */
export const ACCOUNT_PURGE_DELAY_DAYS = 30;

/**
 * Creates or updates the user for a GitHub sign-in. A user who deleted their account and signs
 * in again gets a fresh account: the old row (pending purge) is removed first.
 */
export async function upsertUserFromGitHub(db: Db, p: GitHubProfileInput): Promise<{ user: User; created: boolean }> {
  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(users).where(eq(users.githubUserId, p.githubUserId)).limit(1).for("update");
    const fields = { login: p.login, name: p.name, avatarUrl: p.avatarUrl, email: p.email, lastSeenAt: new Date(), updatedAt: new Date() };
    if (existing && !existing.deletedAt) {
      const [user] = await tx.update(users).set(fields).where(eq(users.id, existing.id)).returning();
      return { user: user!, created: false };
    }
    if (existing) await tx.delete(users).where(eq(users.id, existing.id));
    const [user] = await tx
      .insert(users)
      .values({ githubUserId: p.githubUserId, ...fields })
      .returning();
    return { user: user!, created: true };
  });
}

export async function getUserById(db: Executor, id: string): Promise<User | null> {
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return row ?? null;
}

export interface EncryptedTokens {
  accessTokenCiphertext: string;
  accessTokenExpiresAt: Date | null;
  refreshTokenCiphertext: string | null;
  refreshTokenExpiresAt: Date | null;
}

export async function saveUserTokens(db: Executor, userId: string, t: EncryptedTokens): Promise<void> {
  const values = { ...t, updatedAt: new Date() };
  await db
    .insert(userGithubTokens)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: userGithubTokens.userId, set: values });
}

export async function getUserTokens(db: Executor, userId: string): Promise<UserTokens | null> {
  const [row] = await db.select().from(userGithubTokens).where(eq(userGithubTokens.userId, userId)).limit(1);
  return row ?? null;
}

export async function clearUserTokens(db: Executor, userId: string): Promise<void> {
  await db.delete(userGithubTokens).where(eq(userGithubTokens.userId, userId));
}

/**
 * "Delete account" (RM-0705): marks the user deleted, drops their tokens at once, writes an audit
 * entry, and schedules `user_purge`. Returns false when the user doesn't exist or is already deleted.
 */
export async function requestAccountDeletion(
  db: Db,
  userId: string,
  options: { purgeAfter?: Date; meta?: Record<string, unknown> } = {},
): Promise<boolean> {
  const purgeAfter = options.purgeAfter ?? new Date(Date.now() + ACCOUNT_PURGE_DELAY_DAYS * 86_400_000);
  return db.transaction(async (tx) => {
    const [user] = await tx.update(users).set({ deletedAt: new Date(), updatedAt: new Date() }).where(and(eq(users.id, userId), isNull(users.deletedAt))).returning();
    if (!user) return false;
    await tx.delete(userGithubTokens).where(eq(userGithubTokens.userId, userId));
    await tx.insert(auditLog).values({ actorUserId: userId, action: "account.delete_requested", targetType: "user", targetId: userId, meta: options.meta ?? {} });
    await enqueue(tx, { kind: "user_purge", payload: { userId }, runAfter: purgeAfter });
    return true;
  });
}

/**
 * Removes a deleted user and everything that cascades from them (tokens, installation links,
 * and later follows and tours). Idempotent; never touches a user who isn't marked deleted.
 */
export async function purgeUser(db: Db, userId: string): Promise<"purged" | "gone" | "not_deleted"> {
  return db.transaction(async (tx) => {
    const [user] = await tx.select({ deletedAt: users.deletedAt }).from(users).where(eq(users.id, userId)).limit(1);
    if (!user) return "gone";
    if (!user.deletedAt) return "not_deleted";
    await tx.delete(users).where(and(eq(users.id, userId), isNotNull(users.deletedAt)));
    await tx.insert(auditLog).values({ actorUserId: null, action: "account.purged", targetType: "user", targetId: userId });
    return "purged";
  });
}
