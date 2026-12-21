import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { JobError } from "../runtime/errors";
import type { ChildMessage, StartMessage } from "./protocol";

/** Runs the analyzer child (05 §7.2, RM-0505): memory cap, minimal env, SIGKILL on timeout. */

export interface RunAnalyzerOptions extends Omit<StartMessage, "type"> {
  timeoutMs: number;
  memoryMb: number;
  onProgress?: (p: Extract<ChildMessage, { type: "progress" }>) => void;
  signal?: AbortSignal;
  /** The child entry; defaults to analyzer.js next to the bundled main.js. */
  childPath?: string;
  /** Extra node flags (tests run the TypeScript entry with `--import tsx`). */
  execArgv?: string[];
}

export type AnalyzerResult = Extract<ChildMessage, { type: "result" }>;

/** Bundled: dist/analyzer.js next to dist/main.js. In dev (tsx), the TypeScript entry. */
const fromSource = import.meta.url.endsWith(".ts");
export const DEFAULT_CHILD_PATH = fileURLToPath(new URL(fromSource ? "./child.ts" : "./analyzer.js", import.meta.url));
const DEFAULT_EXEC_ARGV = fromSource ? ["--import", "tsx"] : [];

/**
 * Only what Node needs: no tokens, database URLs or keys ever reach the child, which runs code
 * paths over untrusted input (07 §4.2).
 */
export function childEnv(): NodeJS.ProcessEnv {
  return { NODE_ENV: "production", TZ: "UTC", LANG: "C.UTF-8" };
}

export function runAnalyzer(o: RunAnalyzerOptions): Promise<AnalyzerResult> {
  return new Promise((resolve, reject) => {
    const child = fork(o.childPath ?? DEFAULT_CHILD_PATH, [], {
      execArgv: [`--max-old-space-size=${o.memoryMb}`, "--conditions=react-server", ...(o.execArgv ?? (o.childPath ? [] : DEFAULT_EXEC_ARGV))],
      env: childEnv(),
      stdio: ["ignore", "ignore", "pipe", "ipc"],
      serialization: "json",
    });
    let settled = false;
    let stderr = "";
    let outcome: ChildMessage | null = null;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      o.signal?.removeEventListener("abort", onAbort);
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      fn();
    };
    const timer = setTimeout(
      () => finish(() => reject(new JobError("ANALYSIS_TIMEOUT", `Analysis took longer than ${Math.round(o.timeoutMs / 1000)} s`, { permanent: true }))),
      o.timeoutMs,
    );
    const onAbort = () => finish(() => reject(o.signal?.reason ?? new Error("aborted")));
    o.signal?.addEventListener("abort", onAbort, { once: true });

    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderr.length < 4000) stderr += chunk.toString();
    });
    child.on("message", (m: ChildMessage) => {
      if (m.type === "progress") o.onProgress?.(m);
      else outcome = m;
    });
    child.on("error", (error) => finish(() => reject(new JobError("ANALYSIS_FAILED", `Analyzer failed to start: ${error.message}`))));
    child.on("exit", (code, signal) => {
      const m = outcome as ChildMessage | null;
      if (m?.type === "result") return finish(() => resolve(m));
      if (m?.type === "error")
        return finish(() =>
          reject(new JobError(m.code, m.message, { permanent: m.code !== "ANALYSIS_FAILED" })),
        );
      const oom = /heap limit|out of memory/i.test(stderr);
      finish(() =>
        reject(
          new JobError(
            "ANALYSIS_FAILED",
            oom ? `Analysis ran out of memory (${o.memoryMb} MB)` : `Analyzer exited (${signal ?? code}) without a result`,
            { permanent: oom },
          ),
        ),
      );
    });
    const start: StartMessage = { type: "start", root: o.root, graphPath: o.graphPath, limits: o.limits, source: o.source };
    child.send(start);
  });
}
