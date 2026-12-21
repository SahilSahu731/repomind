/** Terminal output: colors only on a TTY, and never when NO_COLOR or --no-color is set. */
import { styleText } from "node:util";

export class Output {
  readonly color: boolean;

  constructor(
    readonly out: NodeJS.WritableStream = process.stdout,
    readonly err: NodeJS.WritableStream = process.stderr,
    options: { color?: boolean } = {},
  ) {
    const tty = (out as { isTTY?: boolean }).isTTY === true;
    this.color = options.color ?? (tty && !process.env.NO_COLOR);
  }

  style(format: Parameters<typeof styleText>[0], text: string): string {
    return this.color ? styleText(format, text, { validateStream: false }) : text;
  }

  line(text = ""): void {
    this.out.write(`${text}\n`);
  }

  /** Progress and notices go to stderr, so stdout stays clean for pipes (and for MCP). */
  note(text: string): void {
    this.err.write(`${text}\n`);
  }

  error(text: string): void {
    this.err.write(`${this.style("red", "error")} ${text}\n`);
  }
}

/** Exit codes (05 §13). */
export const EXIT = { ok: 0, findings: 1, usage: 2, failed: 3 } as const;

export class UsageError extends Error {}
