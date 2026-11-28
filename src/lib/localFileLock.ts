import { mkdir, open, stat, unlink } from "node:fs/promises";
import path from "node:path";

const lockRetryMs = 25;
const lockTimeoutMs = 10_000;
const staleLockMs = 30_000;

async function wait(delayMs: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, delayMs));
}

async function removeStaleLock(lockFile: string): Promise<void> {
  try {
    const lockStat = await stat(lockFile);
    if (Date.now() - lockStat.mtimeMs > staleLockMs) {
      await unlink(lockFile).catch(() => undefined);
    }
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) {
      throw error;
    }
  }
}

export async function withLocalFileLock<T>(lockFile: string, operation: () => Promise<T>): Promise<T> {
  await mkdir(path.dirname(lockFile), { recursive: true });
  const startedAt = Date.now();

  while (true) {
    try {
      const handle = await open(lockFile, "wx", 0o600);
      await handle.close();
      break;
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) {
        throw error;
      }

      await removeStaleLock(lockFile);
      if (Date.now() - startedAt >= lockTimeoutMs) {
        throw new Error(`Timed out waiting for local storage lock ${path.basename(lockFile)}`);
      }
      await wait(lockRetryMs);
    }
  }

  try {
    return await operation();
  } finally {
    await unlink(lockFile).catch(() => undefined);
  }
}
