import { gzipSync } from "node:zlib";

/**
 * A minimal tar writer for crafting hostile archives (RM-0504) that normal tools refuse to make:
 * traversal, absolute paths, NUL bytes, links, devices, nesting bombs. Long or odd paths go in a
 * PAX header, as real tarballs do.
 */

export type TarType = "file" | "dir" | "symlink" | "hardlink" | "char" | "block" | "fifo";
export interface TarEntry {
  path: string;
  type?: TarType;
  body?: string | Buffer;
  /** Declared size (defaults to the body's). */
  size?: number;
  linkpath?: string;
  mtime?: Date;
  /** Permission bits in the header (default 0o644). */
  mode?: number;
}

const TYPEFLAG: Record<TarType, string> = { file: "0", hardlink: "1", symlink: "2", char: "3", block: "4", dir: "5", fifo: "6" };

function octal(n: number, width: number): string {
  return n.toString(8).padStart(width - 1, "0") + "\0";
}

function header(name: string, typeflag: string, size: number, mtime: Date, linkpath = "", mode = 0o644): Buffer {
  const h = Buffer.alloc(512, 0);
  h.write(name.slice(0, 100), 0, "latin1");
  h.write(octal(mode, 8), 100, "latin1");
  h.write(octal(0, 8), 108, "latin1");
  h.write(octal(0, 8), 116, "latin1");
  h.write(octal(size, 12), 124, "latin1");
  h.write(octal(Math.floor(mtime.getTime() / 1000), 12), 136, "latin1");
  h.write("        ", 148, "latin1");
  h.write(typeflag, 156, "latin1");
  h.write(linkpath.slice(0, 100), 157, "latin1");
  h.write("ustar\0", 257, "latin1");
  h.write("00", 263, "latin1");
  let sum = 0;
  for (const b of h) sum += b;
  h.write(octal(sum, 7) + " ", 148, "latin1");
  return h;
}

const pad = (b: Buffer) => Buffer.concat([b, Buffer.alloc((512 - (b.length % 512)) % 512)]);

function paxRecord(key: string, value: string): string {
  const body = ` ${key}=${value}\n`;
  let len = body.length + 1;
  while (String(len).length + Buffer.byteLength(body) !== len) len = String(len).length + Buffer.byteLength(body);
  return `${len}${body}`;
}

export function makeTarGz(entries: TarEntry[]): Buffer {
  const parts: Buffer[] = [];
  const date = new Date("2026-03-04T05:06:07Z");
  for (const e of entries) {
    const type = e.type ?? "file";
    const body = type === "file" ? Buffer.from(e.body ?? "") : Buffer.alloc(0);
    const size = e.size ?? body.length;
    const needsPax = Buffer.byteLength(e.path) > 99 || /[^\x20-\x7e]/.test(e.path);
    if (needsPax) {
      const pax = Buffer.from(paxRecord("path", e.path) + (e.linkpath ? paxRecord("linkpath", e.linkpath) : ""));
      parts.push(header("PaxHeader", "x", pax.length, e.mtime ?? date), pad(pax));
    }
    parts.push(header(needsPax ? "placeholder" : e.path, TYPEFLAG[type], size, e.mtime ?? date, e.linkpath ?? "", e.mode));
    if (size > 0) parts.push(pad(type === "file" && body.length === size ? body : Buffer.alloc(size)));
  }
  parts.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(parts));
}
