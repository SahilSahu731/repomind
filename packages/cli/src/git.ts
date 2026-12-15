/**
 * Git refs as analysis bases (05 §13): `git archive <ref> | tar -x` into a temporary folder.
 * Never checks out, stashes or touches the working tree.
 */
import { execFile, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { UsageError } from "./output";

const run = promisify(execFile);

/** The commit a ref names, or a usage error. Refs starting with "-" are refused (option injection). */
export async function resolveRef(root: string, ref: string): Promise<string> {
  if (!ref || ref.startsWith("-") || ref.includes("\0")) throw new UsageError(`not a git ref: ${ref}`);
  try {
    const { stdout } = await run(
      "git",
      ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`],
      {
        cwd: root,
      },
    );
    return stdout.trim();
  } catch {
    throw new UsageError(`unknown git ref "${ref}" (is ${root} a git repository?)`);
  }
}

/** The work tree's top folder, and `root`'s folder inside it ("" at the top). */
async function locate(root: string): Promise<{ top: string; prefix: string }> {
  const { stdout } = await run("git", ["rev-parse", "--show-toplevel", "--show-prefix"], { cwd: root });
  const [top = root, prefix = ""] = stdout.split("\n");
  return { top, prefix: prefix.trim().replace(/\/$/, "") };
}

/** Extracts `root` as it was at `ref` into a temporary folder. Call `cleanup` when done. */
export async function exportRef(
  root: string,
  ref: string,
): Promise<{ dir: string; sha: string; cleanup: () => void }> {
  const sha = await resolveRef(root, ref);
  const { top, prefix } = await locate(root);
  const dir = mkdtempSync(path.join(tmpdir(), "repomind-base-"));
  const cleanup = () => rmSync(dir, { recursive: true, force: true });
  try {
    await new Promise<void>((resolve, reject) => {
      // Archive the sub-tree itself (`<sha>:<prefix>`), so paths come out relative to `root`.
      const args = ["archive", "--format=tar", prefix ? `${sha}:${prefix}` : sha];
      // From the top: run inside a sub-folder, git archive would also filter to that folder.
      const git = spawn("git", args, { cwd: top, stdio: ["ignore", "pipe", "pipe"] });
      const tar = spawn("tar", ["-x", "-C", dir], { stdio: ["pipe", "ignore", "pipe"] });
      git.stdout.pipe(tar.stdin);
      let failed = false;
      const fail = (what: string) => (code: number | null) => {
        if (code !== 0 && !failed) {
          failed = true;
          reject(new Error(`${what} exited with ${code}`));
        }
      };
      git.on("close", fail("git archive"));
      git.on("error", reject);
      tar.on("error", reject);
      tar.on("close", (code) => {
        fail("tar")(code);
        if (!failed) resolve();
      });
    });
    return { dir, sha, cleanup };
  } catch (error) {
    cleanup();
    throw error;
  }
}
