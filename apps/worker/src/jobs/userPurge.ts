import { purgeUser, type Db } from "@repomind/db";
import type { Handler } from "../runtime/worker";

/** `user_purge` (RM-0705, 07 §5.2): removes a deleted account and everything that cascades. Idempotent. */
export function userPurgeHandler(deps: { db: Db }): Handler<"user_purge"> {
  return async (ctx) => ({ result: { outcome: await purgeUser(deps.db, ctx.job.payload.userId) } });
}
