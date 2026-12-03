import type { NextResponse } from "next/server";
import { CodedError, requestAccountDeletion } from "@repomind/db";
import { captureServer } from "@/lib/analyticsServer";
import { handle, ok } from "@/lib/apiV1/http";
import { requireApiUser } from "@/lib/auth";
import { getRepomindDb } from "@/lib/repomindDb";

/** `DELETE /-/api/v1/me` (RM-0705, 07 §5.2): delete the signed-in account and sign out. */
export const DELETE = handle(async () => {
  const user = await requireApiUser();
  const db = getRepomindDb();
  if (!db) throw new CodedError("UPSTREAM_UNAVAILABLE");
  await requestAccountDeletion(db.db, user.id);
  captureServer("account_deleted", {});
  const res: NextResponse = ok({ deleted: true });
  for (const name of ["next-auth.session-token", "__Secure-next-auth.session-token"]) res.cookies.delete(name);
  return res;
});
