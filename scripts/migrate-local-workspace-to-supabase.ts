import { loadEnvConfig } from "@next/env";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");

const rows = z.array(z.record(z.string(), z.unknown()));
const workspaceSchema = z.object({
  version: z.literal(1),
  users: rows,
  repos: rows,
  jobs: rows,
  analysisResults: rows,
});
const githubSchema = z.object({
  identities: rows.default([]),
  installations: rows.default([]),
  installationUsers: rows.default([]),
  repositories: rows.default([]),
  deliveries: rows.default([]),
});

type Row = Record<string, unknown>;
interface Table {
  name: string;
  conflict: string;
  columns: string;
  rows: Row[];
}

function configuration() {
  const baseUrl = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!baseUrl || !serviceKey || /placeholder|^replace-|^your[_-]/i.test(serviceKey)) {
    throw new Error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for the destination project.");
  }
  const url = new URL(baseUrl);
  if (url.protocol !== "https:" || !url.hostname.endsWith(".supabase.co") ||
      /^(example\.|your[-_])/.test(url.hostname) || url.username || url.password) {
    throw new Error("SUPABASE_URL must identify the HTTPS origin of the destination Supabase project.");
  }
  return { origin: url.origin, serviceKey };
}

async function readStore(fileName: string, optional = false): Promise<unknown> {
  const filePath = path.join(process.cwd(), ".repomind", fileName);
  try {
    return JSON.parse(await readFile(filePath, "utf8"));
  } catch (error) {
    if (optional && (error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

async function request(
  config: ReturnType<typeof configuration>,
  table: string,
  query: URLSearchParams,
  body?: Row[],
  resolution = "merge-duplicates",
): Promise<Row[]> {
  const response = await fetch(`${config.origin}/rest/v1/${table}?${query}`, {
    method: body ? "POST" : "GET",
    headers: {
      apikey: config.serviceKey,
      Authorization: `Bearer ${config.serviceKey}`,
      ...(body ? { "Content-Type": "application/json", Prefer: `resolution=${resolution},return=minimal` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(`${table} request failed (HTTP ${response.status}): ${error.message ?? response.statusText}`);
  }
  return body ? [] : rows.parse(await response.json());
}

function checkReferences(source: Row[], column: string, target: Set<unknown>, optional = false) {
  for (const row of source) {
    if (optional && row[column] == null) continue;
    if (!target.has(row[column])) throw new Error(`Local records reference a missing ${column}: ${row[column]}`);
  }
}

async function upsert(config: ReturnType<typeof configuration>, table: Table) {
  // PostgREST requires identical top-level keys within each JSON array.
  const batches = new Map<string, Row[]>();
  const columns = table.columns.split(",");
  for (const row of table.rows) {
    const keys = columns.filter((key) => Object.hasOwn(row, key));
    const shape = keys.join(",");
    const batch = batches.get(shape) ?? [];
    batch.push(Object.fromEntries(keys.map((key) => [key, row[key]])));
    batches.set(shape, batch);
  }
  for (const batch of batches.values()) {
    const query = new URLSearchParams({ on_conflict: table.conflict });
    for (let index = 0; index < batch.length; index += 100) {
      // A concurrent sign-in must never replace the immutable GitHub account link.
      const resolution = table.name === "GitHubIdentity" ? "ignore-duplicates" : "merge-duplicates";
      await request(config, table.name, query, batch.slice(index, index + 100), resolution);
    }
  }
  console.log(`Migrated ${table.rows.length} ${table.name} records.`);
}

async function main() {
  const config = configuration();
  const workspace = workspaceSchema.parse(await readStore("workspace.json"));
  const github = githubSchema.parse(await readStore("github.json", true));

  // Older GitHub sign-ins used the numeric GitHub ID as the workspace user ID.
  // Password accounts used UUIDs and cannot be linked by login or email.
  const explicitByAccount = new Map(github.identities.map((identity) => [identity.githubUserId, identity.userId]));
  const explicitByUser = new Map(github.identities.map((identity) => [identity.userId, identity.githubUserId]));
  const legacyAliases = new Map<string, string>();
  for (const user of workspace.users) {
    if (typeof user.id !== "string" || !/^[1-9]\d*$/.test(user.id)) continue;
    if (explicitByUser.has(user.id) && explicitByUser.get(user.id) !== user.id) {
      throw new Error(`Local GitHub identity disagrees with legacy GitHub user ID ${user.id}.`);
    }
    const explicitOwner = explicitByAccount.get(user.id);
    if (typeof explicitOwner === "string") {
      if (explicitOwner !== user.id) legacyAliases.set(user.id, explicitOwner);
    } else {
      github.identities.push({
        userId: user.id,
        githubUserId: user.id,
        login: typeof user.githubUsername === "string" && user.githubUsername ? user.githubUsername : user.id,
        name: user.name ?? null,
        email: user.email ?? null,
        avatarUrl: user.image ?? null,
      });
    }
  }

  const userIds = new Set(workspace.users.map((user) => user.id));
  const installations = new Set(github.installations.map((installation) => installation.id));
  const repos = new Set(workspace.repos.map((repo) => repo.id));
  checkReferences(github.identities, "userId", userIds);
  checkReferences(github.installationUsers, "userId", userIds);
  checkReferences(github.installationUsers, "installationId", installations);
  checkReferences(github.repositories, "installationId", installations);
  checkReferences(workspace.repos, "userId", userIds);
  checkReferences(workspace.repos, "githubInstallationId", installations, true);
  checkReferences(workspace.jobs, "repoId", repos);
  checkReferences(workspace.analysisResults, "repoId", repos);

  // Only these columns are read from each source record and written to Supabase.
  const tables: Table[] = [
    { name: "User", conflict: "id", columns: "id,email,name,image,githubUsername,plan,creditsRemaining,createdAt,updatedAt", rows: workspace.users },
    { name: "GitHubIdentity", conflict: "userId", columns: "userId,githubUserId,login,name,email,avatarUrl,createdAt,updatedAt", rows: github.identities },
    { name: "GitHubInstallation", conflict: "id", columns: "id,accountId,accountLogin,accountType,repositorySelection,permissions,events,suspendedAt,deletedAt,createdAt,updatedAt", rows: github.installations },
    { name: "GitHubInstallationUser", conflict: "installationId,userId", columns: "installationId,userId,createdAt", rows: github.installationUsers },
    { name: "GitHubInstallationRepository", conflict: "installationId,githubRepositoryId", columns: "installationId,githubRepositoryId,owner,name,fullName,isPrivate,htmlUrl,defaultBranch,archived,pushedAt,active,createdAt,updatedAt", rows: github.repositories },
    { name: "GitHubWebhookDelivery", conflict: "deliveryId", columns: "deliveryId,event,status,createdAt,updatedAt", rows: github.deliveries },
    { name: "Repo", conflict: "id", columns: "id,userId,githubUrl,githubInstallationId,githubRepositoryId,isPrivate,owner,name,branch,status,shareSlug,totalFiles,totalLines,defaultLanguage,analyzedAt,expiresAt,errorMessage,createdAt,updatedAt", rows: workspace.repos },
    { name: "Job", conflict: "id", columns: "id,repoId,status,progress,currentStep,errorLog,startedAt,completedAt,createdAt,updatedAt", rows: workspace.jobs },
    { name: "AnalysisResult", conflict: "repoId", columns: "id,repoId,summary,architecture,fileTree,dependencyGraph,entryPoints,startGuide,fileSummaries,techStack,contributionScore,createdAt,updatedAt", rows: workspace.analysisResults },
  ];

  console.log(`Destination ${config.origin}`);
  const linkedUsers = new Set(github.identities.map((identity) => identity.userId));
  const unlinked = workspace.users.filter((user) => !linkedUsers.has(user.id) && !legacyAliases.has(String(user.id))).length;
  if (unlinked) console.warn(`${unlinked} local user records have no GitHub identity. Their reports require manual ownership reconciliation to appear after GitHub sign-in.`);

  for (const table of tables) {
    await request(config, table.name, new URLSearchParams({ select: table.columns, limit: "0" }));
  }

  const destinationUsers = new Map<unknown, string>();
  const localAccountIds = new Set<string>();
  const existingUsers = new Set<string>();
  for (const identity of github.identities) {
    const { githubUserId, userId } = z.object({ githubUserId: z.string().min(1), userId: z.string().min(1) }).parse(identity);
    if (localAccountIds.has(githubUserId) || destinationUsers.has(userId)) throw new Error("Duplicate GitHub identity in the local store.");
    localAccountIds.add(githubUserId);
    const existing = await request(config, "GitHubIdentity", new URLSearchParams({
      select: "userId,githubUserId",
      or: `(userId.eq.${JSON.stringify(userId)},githubUserId.eq.${JSON.stringify(githubUserId)})`,
    }));
    if (existing.some((row) => row.userId === userId && row.githubUserId !== githubUserId)) {
      throw new Error(`The destination user ${userId} belongs to a different GitHub account. Reconcile the ownership conflict before applying.`);
    }
    const linked = existing.find((row) => row.githubUserId === githubUserId);
    if (linked && typeof linked.userId !== "string") throw new Error("Invalid destination GitHub identity.");
    const canonicalId = linked ? String(linked.userId) : userId;
    if (canonicalId !== userId && userIds.has(canonicalId) && legacyAliases.get(canonicalId) !== userId) {
      throw new Error(`Destination account ${canonicalId} collides with another local user. Reconcile the ownership conflict before applying.`);
    }
    destinationUsers.set(userId, canonicalId);
    if (linked) existingUsers.add(userId);
  }
  for (const [legacyUser, explicitUser] of legacyAliases) {
    destinationUsers.set(legacyUser, destinationUsers.get(explicitUser) ?? explicitUser);
  }
  for (const table of tables) {
    if (table.name === "User") {
      // Keep the account already in use on the destination, including its balance.
      table.rows = table.rows.filter((row) => !existingUsers.has(String(row.id)) && !legacyAliases.has(String(row.id)));
    } else if (table.name === "GitHubIdentity" || table.name === "GitHubInstallationUser" || table.name === "Repo") {
      table.rows = table.rows.map((row) => ({ ...row, userId: destinationUsers.get(row.userId) ?? row.userId }));
      if (table.name === "GitHubInstallationUser") {
        table.rows = [...new Map(table.rows.map((row) => [JSON.stringify([row.installationId, row.userId]), row])).values()];
      }
    }
  }
  console.table(tables.map((table) => ({ table: table.name, records: table.rows.length })));
  if (existingUsers.size) console.log(`Reusing ${existingUsers.size} destination GitHub accounts.`);
  console.log("Connection, schema, local references and destination GitHub identity checks passed.");
  if (!process.argv.includes("--apply")) {
    console.log("Dry run complete. Run with --apply to copy the records.");
    return;
  }
  for (const table of tables) await upsert(config, table);
  console.log("Migration complete. Sign in with GitHub on the destination to refresh credentials.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
