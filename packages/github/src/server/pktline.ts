/** Git pkt-line framing (gitprotocol-common): 4 hex digits of length (including themselves), then data. */

export const FLUSH = "0000";
export const DELIM = "0001";

export function pktLine(data: string): string {
  const length = Buffer.byteLength(data) + 4;
  if (length > 65_520) throw new Error("pkt-line too long");
  return length.toString(16).padStart(4, "0") + data;
}

export type Packet = { type: "data"; text: string } | { type: "flush" } | { type: "delim" } | { type: "end" };

/** Decodes a full response body into packets. Throws on malformed framing. */
export function decodePktLines(body: Uint8Array): Packet[] {
  const out: Packet[] = [];
  const buf = Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  let i = 0;
  while (i < buf.length) {
    if (i + 4 > buf.length) throw new Error("Truncated pkt-line header");
    const header = buf.toString("latin1", i, i + 4);
    if (!/^[0-9a-f]{4}$/.test(header)) throw new Error(`Bad pkt-line header ${JSON.stringify(header)}`);
    const length = Number.parseInt(header, 16);
    if (length === 0) out.push({ type: "flush" });
    else if (length === 1) out.push({ type: "delim" });
    else if (length === 2) out.push({ type: "end" });
    else if (length < 4) throw new Error(`Bad pkt-line length ${length}`);
    else {
      if (i + length > buf.length) throw new Error("Truncated pkt-line");
      out.push({ type: "data", text: buf.toString("utf8", i + 4, i + length).replace(/\n$/, "") });
    }
    i += length < 4 ? 4 : length;
  }
  return out;
}
