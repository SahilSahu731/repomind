import "server-only";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { cache } from "react";
import { CodedError, getUserById, type User } from "@repomind/db";
import { dbRecentlyDown, noteDbError } from "@/lib/dbOutage";
import { getRepomindDb } from "@/lib/repomindDb";
import { authOptions } from "./options";

/** Server-side authorization helpers (RM-0703, 07 §4.5). Every user-specific route calls one itself. */

export interface SessionUser {
  id: string;
  githubUserId: string;
  login: string;
  name: string | null;
  image: string | null;
  /** The database row, when the database is reachable. */
  row: User | null;
}

/** The signed-in user, or null. A session for a deleted account counts as signed out. */
export async function getOptionalUser(): Promise<SessionUser | null> {
  const session = await getServerSession(authOptions);
  const u = session?.user;
  if (!u?.id) return null;
  const db = getRepomindDb();
  const row = db ? await getUserById(db.db, u.id) : null;
  if (db && (!row || row.deletedAt)) return null;
  return { id: u.id, githubUserId: u.githubUserId, login: row?.login ?? u.githubUsername, name: row?.name ?? u.name ?? null, image: row?.avatarUrl ?? u.image ?? null, row };
}

/**
 * For what a page shows about the person (a name, an avatar), never for access to data: when the
 * database can't be reached, the session alone is enough, so an outage doesn't take the page down.
 */
export const getDisplayUser = cache(async (): Promise<SessionUser | null> => {
  try {
    if (!dbRecentlyDown()) return await getOptionalUser();
  } catch (error) {
    noteDbError(error);
    console.error("[auth] user lookup failed, using the session:", error instanceof Error ? error.message.split("\n")[0]!.slice(0, 120) : "unknown error");
  }
  const u = (await getServerSession(authOptions))?.user;
  return u?.id ? { id: u.id, githubUserId: u.githubUserId, login: u.githubUsername, name: u.name ?? null, image: u.image ?? null, row: null } : null;
});

/** For pages: the signed-in user, or a redirect to /login that comes back to `returnTo`. */
export async function requireUser(returnTo: string): Promise<SessionUser> {
  const user = await getOptionalUser();
  if (!user) redirect(`/login?callbackUrl=${encodeURIComponent(returnTo)}`);
  return user;
}

/** For API routes: the signed-in user, or `UNAUTHORIZED` (401). */
export async function requireApiUser(): Promise<SessionUser> {
  const user = await getOptionalUser();
  if (!user) throw new CodedError("UNAUTHORIZED");
  return user;
}
