/**
 * Legacy Supabase REST access, kept only so GitHub sign-in keeps working until
 * it moves to the new schema in @repomind/db (RM-0701).
 */
import { env } from "@/lib/env";
import {
  localCheckWorkspaceHealth,
  localEnsureUserExists,
  localGetUserById,
} from "@/lib/localWorkspaceDb";
import { shouldUseLocalWorkspaceDatabase } from "@/lib/runtimeMode";

type RequestMethod = "GET" | "POST" | "PATCH";
type LogicalTable = "User";

interface SupabaseQueryOptions {
  count?: "exact";
  select?: string;
  preferReturnRepresentation?: boolean;
}

export interface UserRow {
  id: string;
}

export interface UserSeedInput {
  id: string;
  email?: string | null;
  name?: string | null;
  image?: string | null;
  githubUsername?: string | null;
}

const TABLE_CANDIDATES: Record<LogicalTable, string[]> = {
  User: ["User", "users", "user_profiles", "Profiles"],
};

function getDatabaseConfig() {
  const baseUrl = env.SUPABASE_URL;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;

  if (!baseUrl || !serviceKey) {
    throw new Error("Supabase database is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  }

  return { baseUrl, serviceKey };
}

async function supabaseRequest<T>(
  tablePath: string,
  method: RequestMethod,
  body?: Record<string, unknown>,
  options?: SupabaseQueryOptions
): Promise<{ data: T; count: number | null }> {
  const { baseUrl, serviceKey } = getDatabaseConfig();

  const headers: Record<string, string> = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
  };

  if (options?.count) {
    headers.Prefer = `count=${options.count}`;
  }

  if (options?.preferReturnRepresentation) {
    headers.Prefer = headers.Prefer
      ? `${headers.Prefer},return=representation`
      : "return=representation";
  }

  const response = await fetch(`${baseUrl}/rest/v1/${tablePath}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : null,
    cache: "no-store",
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => "");
    throw new Error(`Supabase request failed (${response.status}): ${errorBody}`);
  }

  const countHeader = response.headers.get("content-range");
  const count = countHeader && countHeader.includes("/")
    ? Number(countHeader.split("/")[1])
    : null;

  const data = (await response.json().catch(() => [])) as T;
  return { data, count };
}

function encode(value: string): string {
  return encodeURIComponent(value);
}

function isMissingTableError(error: unknown, tableName: string): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  return error.message.includes("PGRST205") && error.message.includes(`public.${tableName}`);
}

function isMissingTableErrorForAnyCandidate(error: unknown, tableNames: string[]): boolean {
  return tableNames.some((tableName) => isMissingTableError(error, tableName));
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && error.message.includes("23505");
}

async function supabaseRequestWithTableFallback<T>(
  logicalTable: LogicalTable,
  suffix: string,
  method: RequestMethod,
  body?: Record<string, unknown>,
  options?: SupabaseQueryOptions
): Promise<{ data: T; count: number | null }> {
  const candidates = TABLE_CANDIDATES[logicalTable];
  let lastMissingTableError: unknown;

  for (const tableName of candidates) {
    try {
      return await supabaseRequest<T>(`${tableName}${suffix}`, method, body, options);
    } catch (error: unknown) {
      if (isMissingTableError(error, tableName)) {
        lastMissingTableError = error;
        continue;
      }

      throw error;
    }
  }

  throw (
    lastMissingTableError ??
    new Error(`Supabase request failed: No matching table for ${logicalTable}`)
  );
}

export async function getUserById(userId: string): Promise<UserRow | null> {
  if (shouldUseLocalWorkspaceDatabase()) {
    return localGetUserById(userId);
  }

  try {
    const result = await supabaseRequestWithTableFallback<UserRow[]>(
      "User",
      `?select=id&id=eq.${encode(userId)}&limit=1`,
      "GET"
    );

    return result.data[0] ?? null;
  } catch (error: unknown) {
    if (isMissingTableErrorForAnyCandidate(error, TABLE_CANDIDATES.User)) {
      return null;
    }

    throw error;
  }
}

export async function ensureUserExists(input: UserSeedInput): Promise<void> {
  if (shouldUseLocalWorkspaceDatabase()) {
    return localEnsureUserExists(input);
  }

  try {
    const existing = await getUserById(input.id);
    if (existing) {
      await supabaseRequestWithTableFallback<unknown[]>(
        "User",
        `?id=eq.${encode(input.id)}`,
        "PATCH",
        {
          email: input.email ?? null,
          name: input.name ?? null,
          image: input.image ?? null,
          githubUsername: input.githubUsername ?? null,
        }
      );
      return;
    }

    await supabaseRequestWithTableFallback<unknown[]>("User", "", "POST", {
      id: input.id,
      email: input.email ?? null,
      name: input.name ?? null,
      image: input.image ?? null,
      githubUsername: input.githubUsername ?? null,
    });
  } catch (error: unknown) {
    if (isUniqueViolation(error)) {
      return;
    }

    throw error;
  }
}

export async function checkSupabaseDatabaseHealth(): Promise<void> {
  if (shouldUseLocalWorkspaceDatabase()) {
    return localCheckWorkspaceHealth();
  }

  await supabaseRequestWithTableFallback<{ id: string }[]>("User", "?select=id&limit=1", "GET");
}
