import { sql } from "drizzle-orm";
import { bigint, check, index, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { repositories, users } from "./core";

/** GitHub App installations and webhook deliveries (05 §5, RM-0402). Used from S10. */

const ts = (name: string) => timestamp(name, { withTimezone: true });

export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    deliveryId: text("delivery_id").primaryKey(),
    event: text("event").notNull(),
    action: text("action"),
    installationId: bigint("installation_id", { mode: "number" }),
    status: text("status", { enum: ["received", "processed", "ignored", "failed"] }).notNull(),
    error: text("error"),
    receivedAt: ts("received_at").notNull().defaultNow(),
    processedAt: ts("processed_at"),
  },
  (t) => [
    check("webhook_deliveries_status_check", sql`${t.status} in ('received', 'processed', 'ignored', 'failed')`),
    index("webhook_deliveries_received_idx").on(t.receivedAt),
  ],
);

export const githubInstallations = pgTable(
  "github_installations",
  {
    id: bigint("id", { mode: "number" }).primaryKey(),
    accountId: bigint("account_id", { mode: "number" }).notNull(),
    accountLogin: text("account_login").notNull(),
    accountType: text("account_type", { enum: ["User", "Organization"] }).notNull(),
    repositorySelection: text("repository_selection", { enum: ["all", "selected"] }).notNull(),
    permissions: jsonb("permissions").notNull().default({}),
    events: jsonb("events").notNull().default([]),
    suspendedAt: ts("suspended_at"),
    deletedAt: ts("deleted_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("github_installations_account_type_check", sql`${t.accountType} in ('User', 'Organization')`),
    check("github_installations_repository_selection_check", sql`${t.repositorySelection} in ('all', 'selected')`),
  ],
);

export const installationRepositories = pgTable(
  "installation_repositories",
  {
    installationId: bigint("installation_id", { mode: "number" })
      .notNull()
      .references(() => githubInstallations.id, { onDelete: "cascade" }),
    repositoryId: uuid("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    addedAt: ts("added_at").notNull().defaultNow(),
    removedAt: ts("removed_at"),
  },
  (t) => [
    primaryKey({ columns: [t.installationId, t.repositoryId] }),
    index("installation_repositories_repo_idx")
      .on(t.repositoryId)
      .where(sql`${t.removedAt} is null`),
  ],
);

export const userInstallations = pgTable(
  "user_installations",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    installationId: bigint("installation_id", { mode: "number" })
      .notNull()
      .references(() => githubInstallations.id, { onDelete: "cascade" }),
    linkedAt: ts("linked_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.installationId] })],
);
