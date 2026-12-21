/**
 * A tiny JS/TS highlighter for source peek (RM-0608). It returns tokens, never HTML, so source
 * text is always rendered as React text (escaped). Not a parser: good enough to read code.
 */

export type TokenKind = "kw" | "str" | "com" | "num" | "txt";
export interface Token {
  kind: TokenKind;
  text: string;
}

const KEYWORDS = new Set(
  (
    "import export from as default const let var function return if else for while do switch case break continue " +
    "new class extends implements interface type enum async await yield try catch finally throw typeof instanceof in of " +
    "void null undefined true false this super public private protected readonly static declare namespace module require"
  ).split(" "),
);

const RE = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(\b\d[\d_]*(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)/g;

export const MAX_PEEK_BYTES = 200 * 1024;

export function highlight(source: string): Token[] {
  const out: Token[] = [];
  let last = 0;
  for (const m of source.matchAll(RE)) {
    const i = m.index;
    if (i > last) out.push({ kind: "txt", text: source.slice(last, i) });
    const kind: TokenKind = m[1] ? "com" : m[2] ? "str" : m[3] ? "num" : KEYWORDS.has(m[4]!) ? "kw" : "txt";
    out.push({ kind, text: m[0] });
    last = i + m[0].length;
  }
  if (last < source.length) out.push({ kind: "txt", text: source.slice(last) });
  return out;
}
