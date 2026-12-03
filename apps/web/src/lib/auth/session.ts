import "server-only";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { CodedError, getUserById, type User } from "@repomind/db";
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
