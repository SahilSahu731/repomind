/**
 * Development-only, file-backed user store used by the legacy sign-in flow.
 * Removed when sign-in moves to the new schema (RM-0701).
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { withLocalFileLock } from "@/lib/localFileLock";
import type { UserRow, UserSeedInput } from "@/lib/supabaseDb";

interface LocalUserRow {
  id: string;
  email: string | null;
  name: string | null;
  image: string | null;
  githubUsername: string | null;
  createdAt: string;
  updatedAt: string;
}

interface LocalWorkspaceData {
  version: 1;
  users: LocalUserRow[];
}

const workspaceDirectory = path.join(process.cwd(), ".repomind");
const workspaceFile = path.join(workspaceDirectory, "workspace.json");
const workspaceLockFile = path.join(workspaceDirectory, "workspace.lock");
let mutationQueue: Promise<void> = Promise.resolve();

function emptyWorkspace(): LocalWorkspaceData {
  return {
    version: 1,
    users: [],
  };
}

function isWorkspaceData(value: unknown): value is LocalWorkspaceData {
  if (!value || typeof value !== "object") {
    return false;
  }

  const candidate = value as Partial<LocalWorkspaceData>;
  return (
    candidate.version === 1 &&
    Array.isArray(candidate.users)
  );
}

async function readWorkspace(): Promise<LocalWorkspaceData> {
  try {
    const contents = await readFile(workspaceFile, "utf8");
    const parsed = JSON.parse(contents) as unknown;
    if (!isWorkspaceData(parsed)) {
      throw new Error("Local workspace database has an invalid format");
    }
    return parsed;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return emptyWorkspace();
    }
    throw error;
  }
}

async function writeWorkspace(workspace: LocalWorkspaceData): Promise<void> {
  await mkdir(workspaceDirectory, { recursive: true });
  const temporaryFile = path.join(
    workspaceDirectory,
    `workspace-${process.pid}-${randomUUID()}.tmp`
  );

  try {
    await writeFile(temporaryFile, JSON.stringify(workspace, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
    await rename(temporaryFile, workspaceFile);
  } catch (error) {
    await unlink(temporaryFile).catch(() => undefined);
    throw error;
  }
}

async function readConsistentWorkspace(): Promise<LocalWorkspaceData> {
  await mutationQueue;
  return readWorkspace();
}

async function mutateWorkspace<T>(
  mutate: (workspace: LocalWorkspaceData) => T | Promise<T>
): Promise<T> {
  const operation = mutationQueue.then(() =>
    withLocalFileLock(workspaceLockFile, async () => {
      const workspace = await readWorkspace();
      const result = await mutate(workspace);
      await writeWorkspace(workspace);
      return result;
    })
  );

  mutationQueue = operation.then(
    () => undefined,
    () => undefined
  );
  return operation;
}

export async function localGetUserById(
  userId: string
): Promise<UserRow | null> {
  const workspace = await readConsistentWorkspace();
  const user = workspace.users.find((candidate) => candidate.id === userId);
  return user
    ? { id: user.id }
    : null;
}

export async function localEnsureUserExists(input: UserSeedInput): Promise<void> {
  await mutateWorkspace((workspace) => {
    const now = new Date().toISOString();
    const index = workspace.users.findIndex((user) => user.id === input.id);

    if (index >= 0) {
      const existing = workspace.users[index]!;
      workspace.users[index] = {
        ...existing,
        email: input.email ?? existing.email,
        name: input.name ?? existing.name,
        image: input.image ?? existing.image,
        githubUsername: input.githubUsername ?? existing.githubUsername,
        updatedAt: now,
      };
      return;
    }

    workspace.users.push({
      id: input.id,
      email: input.email ?? null,
      name: input.name ?? null,
      image: input.image ?? null,
      githubUsername: input.githubUsername ?? null,
      createdAt: now,
      updatedAt: now,
    });
  });
}

export async function localCheckWorkspaceHealth(): Promise<void> {
  await readConsistentWorkspace();
}
