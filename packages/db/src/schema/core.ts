import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/** Users, repositories, refs, and snapshots (05 §5, RM-0402). */

const ts = (name: string) => timestamp(name, { withTimezone: true });
const created = () => ts("created_at").notNull().defaultNow();
const updated = () => ts("updated_at").notNull().defaultNow();

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    githubUserId: bigint("github_user_id", { mode: "number" }).notNull().unique(),
    login: text("login").notNull(),
    name: text("name"),
    avatarUrl: text("avatar_url"),
    email: text("email"),
    createdAt: created(),
    updatedAt: updated(),
    lastSeenAt: ts("last_seen_at"),
    deletedAt: ts("deleted_at"),
  },
  (t) => [index("users_login_lower_idx").on(sql`lower(${t.login})`)],
);

export const userGithubTokens = pgTable("user_github_tokens", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  accessTokenCiphertext: text("access_token_ciphertext").notNull(),
  accessTokenExpiresAt: ts("access_token_expires_at"),
  refreshTokenCiphertext: text("refresh_token_ciphertext"),
  refreshTokenExpiresAt: ts("refresh_token_expires_at"),
  updatedAt: updated(),
});

export const repositories = pgTable(
  "repositories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    githubRepoId: bigint("github_repo_id", { mode: "number" }).unique(),
    owner: text("owner").notNull(),
    name: text("name").notNull(),
    fullNameLower: text("full_name_lower").generatedAlwaysAs(sql`lower(owner || '/' || name)`),
    isPrivate: boolean("is_private").notNull().default(false),
    defaultBranch: text("default_branch"),
    description: text("description"),
    stars: integer("stars"),
    primaryLanguage: text("primary_language"),
    topics: text("topics").array().notNull().default(sql`'{}'`),
    archived: boolean("archived").notNull().default(false),
    pushedAt: ts("pushed_at"),
    headSha: text("head_sha"),
    headCheckedAt: ts("head_checked_at"),
    metadataEtag: text("metadata_etag"),
    metadataSyncedAt: ts("metadata_synced_at"),
    featuredRank: integer("featured_rank"),
    latestSnapshotId: uuid("latest_snapshot_id"),
    blockedReason: text("blocked_reason"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [
    check("repositories_head_sha_check", sql`${t.headSha} ~ '^[0-9a-f]{40}$'`),
    uniqueIndex("repositories_full_name_lower_key").on(t.fullNameLower),
    index("repositories_featured_idx").on(t.featuredRank).where(sql`${t.featuredRank} is not null`),
    foreignKey({
      name: "repositories_latest_snapshot_fk",
      columns: [t.latestSnapshotId],
      foreignColumns: [snapshots.id],
    }).onDelete("set null"),
  ],
);

export const repositoryRefs = pgTable(
  "repository_refs",
  {
    repositoryId: uuid("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    ref: text("ref").notNull(),
    commitSha: text("commit_sha").notNull(),
    resolvedAt: ts("resolved_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.repositoryId, t.ref] }),
    check("repository_refs_commit_sha_check", sql`${t.commitSha} ~ '^[0-9a-f]{40}$'`),
  ],
);

export const SNAPSHOT_STATUSES = ["queued", "running", "ready", "failed"] as const;
export type SnapshotStatus = (typeof SNAPSHOT_STATUSES)[number];

/** `stats` column: GraphSummary plus lists for SEO and repo pages (RM-0506). */
export interface SnapshotStats {
  files: number;
  sourceFiles: number;
  edges: number;
  packages: number;
  cycles: number;
  entryPoints: number;
  loc: number;
  languages: Record<string, number>;
  frameworks: string[];
  truncated: boolean;
  hotspots: Array<{ path: string; fanIn: number }>;
  entryPointPaths: string[];
}

export const snapshots = pgTable(
  "snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    repositoryId: uuid("repository_id")
      .notNull()
      .references((): AnyPgColumn => repositories.id, { onDelete: "cascade" }),
    commitSha: text("commit_sha").notNull(),
    engineCompat: integer("engine_compat").notNull(),
    engineVersion: text("engine_version"),
    status: text("status", { enum: SNAPSHOT_STATUSES }).notNull().default("queued"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    stats: jsonb("stats").$type<SnapshotStats>(),
    rulesSummary: jsonb("rules_summary").$type<{ errors: number; warnings: number; configValid: boolean }>(),
    artifactKey: text("artifact_key"),
    artifactBytes: integer("artifact_bytes"),
    artifactSha256: text("artifact_sha256"),
    commitDate: ts("commit_date"),
    pinned: boolean("pinned").notNull().default(false),
    startedAt: ts("started_at"),
    finishedAt: ts("finished_at"),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [
    check("snapshots_commit_sha_check", sql`${t.commitSha} ~ '^[0-9a-f]{40}$'`),
    check("snapshots_status_check", sql`${t.status} in ('queued', 'running', 'ready', 'failed')`),
    unique("snapshots_repository_id_commit_sha_engine_compat_key").on(t.repositoryId, t.commitSha, t.engineCompat),
    index("snapshots_repo_ready_idx")
      .on(t.repositoryId, t.finishedAt.desc().nullsFirst())
      .where(sql`${t.status} = 'ready'`),
  ],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    meta: jsonb("meta").notNull().default({}),
    createdAt: created(),
  },
  (t) => [index("audit_log_created_idx").on(t.createdAt)],
);
