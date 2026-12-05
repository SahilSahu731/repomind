import "server-only";

/** Typed Postgres access, migrations, and the job queue (05 §5–6). Server-only. */

export * from "./schema";
export * from "./client";
export * from "./errorCodes";
export * from "./jobKinds";
export * from "./queue";
export * from "./repositories";
export * from "./snapshots";
export * from "./ops";
export * from "./retention";
export * from "./users";
export * from "./explore";
export { MIGRATIONS_FOLDER, runMigrations } from "./migrate";

import { JOB_KINDS, type JobKind } from "./schema/jobs";

export function isJobKind(value: string): value is JobKind {
  return (JOB_KINDS as readonly string[]).includes(value);
}
