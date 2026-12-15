/**
 * Function fingerprints for near-duplicate detection (RM-1805). Pure and browser-safe. Works on
 * the source text with its own tokenizer instead of the oxc AST (reading oxc's AST costs about 3×
 * the parse, see extract/extractJs.ts): one pass over the characters into typed arrays, with no
 * per-token strings. About 45 MB/s on one core.
 *
 * Each function body becomes a token stream with local names and literals abstracted (so renamed
 * copies match) and semicolons dropped (so ASI style doesn't matter), hashed as k-grams, then
 * winnowed (Schleimer et al., 2003): a sparse set of hashes such that any shared run of at least
 * `K + W - 1` tokens shares a hash.
 */

export interface FunctionPrint {
  /** The declared or assigned name; anonymous functions are "(anonymous)". */
  name: string;
  /** 1-based lines of the body's braces. */
  line: number;
  endLine: number;
  /** Tokens in the body. */
  tokens: number;
  /** Winnowed k-gram hashes, sorted, unique. */
  prints: number[];
}

/** Functions with fewer body tokens are ignored (one-liners match everywhere). */
export const MIN_FUNCTION_TOKENS = 50;
const K = 9;
const W = 6;
const MAX_FUNCTIONS_PER_FILE = 2000;

const IDENT = 0;
const KEYWORD = 1;
const PUNCT = 2;
const LITERAL = 3;

/** Punctuation codes are the character code; these two are pairs. */
const ARROW = 1; // =>
const SEMI = 59;
const C = (ch: string): number => ch.charCodeAt(0);
const [LPAREN, RPAREN, LBRACK, RBRACK, LBRACE, RBRACE, COLON, EQ, COMMA, STAR, LT, GT, PIPE, AMP, DOT] = [
  "(", ")", "[", "]", "{", "}", ":", "=", ",", "*", "<", ">", "|", "&", ".",
].map(C) as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];

const KEYWORDS = [
  "async", "await", "break", "case", "catch", "class", "const", "continue", "debugger", "default",
  "delete", "do", "else", "export", "extends", "false", "finally", "for", "function", "if", "import",
  "in", "instanceof", "let", "new", "null", "of", "return", "static", "super", "switch", "this",
  "throw", "true", "try", "typeof", "undefined", "var", "void", "while", "with", "yield",
];
/** Keyword codes are 1000 + index. */
const KW = (word: string): number => 1000 + KEYWORDS.indexOf(word);
const KW_FUNCTION = KW("function");
const KW_ASYNC = KW("async");
/** After these, `/` starts a regular expression rather than dividing. */
const REGEX_AFTER = new Set(
  ["return", "typeof", "case", "do", "else", "in", "of", "new", "delete", "void", "throw", "yield", "await", "instanceof"].map(KW),
);
/** Words that look like `name(…) {` but aren't methods. */
const CONTROL = new Set(["if", "for", "while", "switch", "catch", "with", "function", "return", "typeof", "await", "yield", "new", "super", "import"]);
const METHOD_MODIFIERS = new Set(["async", "get", "set", "static", "public", "private", "protected", "readonly", "override", "abstract"]);

function fnv(text: string, from: number, to: number): number {
  let h = 0x811c9dc5;
  for (let i = from; i < to; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h | 0;
}
const fnvOf = (s: string): number => fnv(s, 0, s.length);
const KEYWORD_HASH = KEYWORDS.map(fnvOf);
/** Keyword indexes by length, then first letter. */
const KEYWORDS_BY_LENGTH: number[][][] = [];
KEYWORDS.forEach((w, i) => {
  const byFirst = (KEYWORDS_BY_LENGTH[w.length] ??= []);
  (byFirst[w.charCodeAt(0) - 97] ??= []).push(i);
});
/** The keyword spelled at `text[at, at + length)`, or -1. */
function keywordAt(text: string, at: number, length: number): number {
  const candidates = KEYWORDS_BY_LENGTH[length]?.[text.charCodeAt(at) - 97];
  if (!candidates) return -1;
  for (const k of candidates) if (text.startsWith(KEYWORDS[k]!, at)) return k;
  return -1;
}
const H_IDENT = fnvOf("$id");
const H_LITERAL = fnvOf("$lit");

const isIdStart = (c: number): boolean =>
  (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || c === 95 || c === 36 || c > 127;
const isIdPart = (c: number): boolean => isIdStart(c) || (c >= 48 && c <= 57);
const isDigit = (c: number): boolean => c >= 48 && c <= 57;

interface Tokens {
  n: number;
  kind: Uint8Array;
  /** Punctuation: its code; keywords: their code; otherwise 0. */
  code: Int32Array;
  start: Int32Array;
  end: Int32Array;
  hash: Int32Array;
}

/** Tokenizes JS/TS (and, roughly, JSX). Linear; never throws. */
function tokenize(text: string): Tokens {
  const len = text.length;
  let cap = (len >> 2) + 64; // about one token per 4–6 characters; grows when needed
  let kind = new Uint8Array(cap);
  let code = new Int32Array(cap);
  let start = new Int32Array(cap);
  let end = new Int32Array(cap);
  let hash = new Int32Array(cap);
  let n = 0;
  /** Brace depth at each open template `${`, to know which `}` resumes the template. */
  const templates: number[] = [];
  let braces = 0;
  let i = 0;

  while (i < len) {
    let c = text.charCodeAt(i);
    while (c === 32 || c === 10 || c === 9 || c === 13) c = text.charCodeAt(++i);
    if (i >= len) break;
    if (c === 0xfeff) {
      i++;
      continue;
    }
    if (n + 2 >= cap) {
      cap *= 2;
      const k2 = new Uint8Array(cap);
      k2.set(kind);
      kind = k2;
      const c2 = new Int32Array(cap);
      c2.set(code);
      code = c2;
      const s2 = new Int32Array(cap);
      s2.set(start);
      start = s2;
      const e2 = new Int32Array(cap);
      e2.set(end);
      end = e2;
      const h2 = new Int32Array(cap);
      h2.set(hash);
      hash = h2;
    }
    let tk = PUNCT;
    let tc = c;
    let th = 0;
    let j = i + 1;
    if (isIdStart(c) || c === 35) {
      while (j < len && isIdPart(text.charCodeAt(j))) j++;
      const kw = c >= 97 && c <= 121 ? keywordAt(text, i, j - i) : -1;
      if (kw >= 0) {
        tk = KEYWORD;
        tc = 1000 + kw;
        th = KEYWORD_HASH[kw]!;
      } else {
        tk = IDENT;
        tc = 0;
        // Property names after "." stay as written: renaming a copy changes locals, not the APIs it calls.
        th = n > 0 && kind[n - 1] === PUNCT && code[n - 1] === DOT ? fnv(text, i, j) : H_IDENT;
      }
    } else if (c === 47 && (text.charCodeAt(i + 1) === 47 || text.charCodeAt(i + 1) === 42)) {
      if (text.charCodeAt(i + 1) === 47) {
        const nl = text.indexOf("\n", i);
        i = nl < 0 ? len : nl;
      } else {
        const close = text.indexOf("*/", i + 2);
        i = close < 0 ? len : close + 2;
      }
      continue;
    } else if (c === 47 && regexAllowed(kind, code, n)) {
      let cls = false;
      let closed = false;
      while (j < len) {
        const e = text.charCodeAt(j);
        if (e === 10) break;
        if (e === 92) j += 2;
        else {
          if (e === 91) cls = true;
          else if (e === 93) cls = false;
          else if (e === 47 && !cls) {
            closed = true;
            break;
          }
          j++;
        }
      }
      if (closed) {
        j++;
        while (j < len && isIdPart(text.charCodeAt(j))) j++;
        tk = LITERAL;
        tc = 0;
        th = H_LITERAL;
      } else j = i + 1; // a lone "/"
    } else if (c === 34 || c === 39) {
      while (j < len) {
        const e = text.charCodeAt(j);
        if (e === c || e === 10) break;
        j += e === 92 ? 2 : 1;
      }
      if (j < len && text.charCodeAt(j) === c) {
        j++;
        tk = LITERAL;
        tc = 0;
        th = H_LITERAL;
      } else j = i + 1; // unterminated on its line: an apostrophe in JSX text, one character
    } else if (c === 96 || (c === RBRACE && templates.length > 0 && templates[templates.length - 1] === braces - 1)) {
      // Template text from after "`" or the "}" that ends a `${…}`, to the closing "`" or the next "${".
      if (c === RBRACE) {
        templates.pop();
        braces--;
      }
      while (j < len) {
        const e = text.charCodeAt(j);
        if (e === 92) j += 2;
        else if (e === 96) {
          j++;
          break;
        } else if (e === 36 && text.charCodeAt(j + 1) === 123) {
          j += 2;
          templates.push(braces);
          braces++;
          break;
        } else j++;
      }
      if (j > len) j = len;
      tk = LITERAL;
      tc = 0;
      th = H_LITERAL;
    } else if (isDigit(c) || (c === 46 && isDigit(text.charCodeAt(i + 1)))) {
      while (j < len) {
        const e = text.charCodeAt(j);
        if (isIdPart(e) || e === 46) j++;
        else if ((e === 43 || e === 45) && (text.charCodeAt(j - 1) | 32) === 101) j++;
        else break;
      }
      tk = LITERAL;
      tc = 0;
      th = H_LITERAL;
    } else if (c === EQ && text.charCodeAt(i + 1) === GT) {
      j = i + 2;
      tc = ARROW;
      th = 0x51ed270b;
    } else if (c === 63 && text.charCodeAt(i + 1) === DOT && !isDigit(text.charCodeAt(i + 2))) {
      j = i + 2;
      tc = DOT; // `?.` hashes as `.`
      th = Math.imul(DOT, 0x9e3779b1);
    } else {
      if (c === LBRACE) braces++;
      else if (c === RBRACE) braces--;
      th = Math.imul(c, 0x9e3779b1);
    }
    kind[n] = tk;
    code[n] = tc;
    start[n] = i;
    end[n] = j;
    hash[n] = th;
    n++;
    i = j;
  }
  return { n, kind, code, start, end, hash };
}

/** Whether a "/" after token `n - 1` starts a regular expression rather than dividing. */
function regexAllowed(kind: Uint8Array, code: Int32Array, n: number): boolean {
  if (n === 0) return true;
  const k = kind[n - 1];
  if (k === LITERAL || k === IDENT) return false;
  const c = code[n - 1]!;
  if (k === KEYWORD) return REGEX_AFTER.has(c);
  // `</` closes a JSX tag.
  return c !== RPAREN && c !== RBRACK && c !== RBRACE && c !== LT;
}

/** Index of the matching bracket for every ( [ { and ) ] }; -1 when unbalanced. */
function matchBrackets(t: Tokens): Int32Array {
  const match = new Int32Array(t.n).fill(-1);
  const stack: number[] = [];
  for (let i = 0; i < t.n; i++) {
    if (t.kind[i] !== PUNCT) continue;
    const c = t.code[i];
    if (c === LPAREN || c === LBRACK || c === LBRACE) stack.push(i);
    else if (c === RPAREN || c === RBRACK || c === RBRACE) {
      const open = stack.pop();
      if (open === undefined) continue;
      match[open] = i;
      match[i] = open;
    }
  }
  return match;
}

/**
 * Winnows the whole file once: positions of the k-grams picked (each window of W contributes its
 * smallest hash, rightmost on ties), ascending. A sliding-window minimum keeps it linear.
 */
function winnowPositions(grams: Uint32Array): Int32Array {
  const count = grams.length;
  const out = new Int32Array(count);
  let picked = 0;
  if (count === 0) return out;
  const deque = new Int32Array(count);
  let head = 0;
  let tail = 0;
  let last = -1;
  for (let j = 0; j < count; j++) {
    const v = grams[j]!;
    while (tail > head && grams[deque[tail - 1]!]! >= v) tail--;
    deque[tail++] = j;
    const w = j - W + 1;
    if (w < 0 && j < count - 1) continue;
    while (deque[head]! < w) head++;
    const min = deque[head]!;
    if (min !== last) {
      out[picked++] = min;
      last = min;
    }
  }
  return out.subarray(0, picked);
}

/** Hashes of the picked k-grams that lie in `[from, to)`, sorted and unique. */
function printsIn(grams: Uint32Array, picked: Int32Array, from: number, to: number): number[] {
  let lo = 0;
  let hi = picked.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (picked[mid]! < from) lo = mid + 1;
    else hi = mid;
  }
  let end = lo;
  while (end < picked.length && picked[end]! < to) end++;
  const sorted = new Uint32Array(end - lo);
  for (let k = lo; k < end; k++) sorted[k - lo] = grams[picked[k]!]!;
  sorted.sort();
  const out: number[] = [];
  for (let k = 0; k < sorted.length; k++) if (k === 0 || sorted[k] !== sorted[k - 1]) out.push(sorted[k]!);
  return out;
}

/** Fingerprints every function body of at least `minTokens` tokens, in source order. */
export function fingerprintFunctions(text: string, minTokens = MIN_FUNCTION_TOKENS): FunctionPrint[] {
  const t = tokenize(text);
  const n = t.n;
  const match = matchBrackets(t);
  const word = (i: number): string => text.slice(t.start[i], t.end[i]);
  const punct = (i: number, code: number): boolean => i >= 0 && i < n && t.kind[i] === PUNCT && t.code[i] === code;
  const ident = (i: number): boolean => i >= 0 && i < n && t.kind[i] === IDENT;

  /** After a parameter list's ")" at `close`, the index of the body "{", or -1. */
  const bodyAfter = (close: number): number => {
    let j = close + 1;
    if (!punct(j, COLON)) return punct(j, LBRACE) ? j : -1;
    // A return type: skip it to the body. Object types (`{ … }` where a type can start) are skipped whole.
    let depth = 0;
    for (j++; j < n && j < close + 400; j++) {
      if (t.kind[j] !== PUNCT) continue;
      const ch = t.code[j]!;
      if (ch === LPAREN || ch === LBRACK || ch === LT) depth++;
      else if (ch === RPAREN || ch === RBRACK || ch === GT) depth--;
      else if (ch === LBRACE) {
        const p = t.kind[j - 1] === PUNCT ? t.code[j - 1]! : -1;
        const typeStart = p === COLON || p === PIPE || p === AMP || p === COMMA || p === LT || p === ARROW;
        if (depth > 0 || typeStart) {
          if (match[j]! < 0) return -1;
          j = match[j]!;
          continue;
        }
        return j;
      } else if (depth <= 0 && (ch === SEMI || ch === RBRACE || ch === EQ)) return -1;
    }
    return -1;
  };

  const found = new Map<number, string>(); // body "{" → name
  for (let i = 0; i < n && found.size < MAX_FUNCTIONS_PER_FILE; i++) {
    const k = t.kind[i];
    if (k === KEYWORD) {
      if (t.code[i] !== KW_FUNCTION) continue;
      let j = i + 1;
      if (punct(j, STAR)) j++;
      let name = "(anonymous)";
      if (ident(j)) name = word(j++);
      if (punct(j, LT)) while (j < n && !punct(j, LPAREN)) j++;
      if (!punct(j, LPAREN) || match[j]! < 0) continue;
      const body = bodyAfter(match[j]!);
      if (body >= 0) found.set(body, name);
    } else if (k === PUNCT) {
      if (t.code[i] !== ARROW || !punct(i + 1, LBRACE)) continue;
      // Name: `name = (…) =>`, `name: (…) =>`, `name = async x =>`.
      let j = i - 1;
      // A return type `(…): T =>`: step back to the parameters' ")".
      for (let k = j, steps = 0; k > 0 && steps < 40 && !punct(j, RPAREN); k--, steps++) {
        if (punct(k, RPAREN) && punct(k + 1, COLON)) j = k;
        else if (punct(k, SEMI) || punct(k, LBRACE) || punct(k, RBRACE) || punct(k, EQ)) break;
      }
      if (punct(j, RPAREN) && match[j]! >= 0) j = match[j]! - 1;
      else if (ident(j)) j--;
      else {
        found.set(i + 1, "(anonymous)");
        continue;
      }
      if (t.kind[j] === KEYWORD && t.code[j] === KW_ASYNC) j--;
      const named = (punct(j, EQ) || punct(j, COLON)) && ident(j - 1);
      found.set(i + 1, named ? word(j - 1) : "(anonymous)");
    } else if (k === IDENT) {
      // Methods: `name(…) {` in a class body or object literal.
      if (!punct(i + 1, LPAREN) || match[i + 1]! < 0) continue;
      let p = i - 1;
      while (p >= 0 && (t.kind[p] === IDENT || t.kind[p] === KEYWORD) && METHOD_MODIFIERS.has(word(p))) p--;
      if (p >= 0) {
        if (t.kind[p] !== PUNCT) continue;
        const c = t.code[p];
        if (c !== LBRACE && c !== RBRACE && c !== SEMI && c !== COMMA && c !== STAR) continue;
      }
      const name = word(i);
      if (CONTROL.has(name)) continue;
      const body = bodyAfter(match[i + 1]!);
      if (body >= 0) found.set(body, name);
    }
  }
  if (found.size === 0) return [];

  // k-gram hashes over the whole file, semicolons left out; `at[i]` is the gram that starts at token i.
  const keep = new Int32Array(n);
  const at = new Int32Array(n + 1);
  let m = 0;
  for (let i = 0; i < n; i++) {
    at[i] = m;
    if (!(t.kind[i] === PUNCT && t.code[i] === SEMI)) keep[m++] = t.hash[i]!;
  }
  at[n] = m;
  // Rolling polynomial hash, base 31, mod 2^32.
  const grams = new Uint32Array(Math.max(0, m - K + 1));
  if (grams.length > 0) {
    let top = 1; // 31^(K-1)
    for (let j = 1; j < K; j++) top = Math.imul(top, 31);
    let h = 0;
    for (let j = 0; j < K; j++) h = (Math.imul(h, 31) + keep[j]!) | 0;
    grams[0] = h;
    for (let i = 1; i < grams.length; i++) {
      h = (Math.imul((h - Math.imul(keep[i - 1]!, top)) | 0, 31) + keep[i + K - 1]!) | 0;
      grams[i] = h; // stored unsigned
    }
  }

  const picked = winnowPositions(grams);

  let lines: number[] | undefined;
  const lineOf = (offset: number): number => {
    if (!lines) {
      lines = [0];
      for (let x = text.indexOf("\n"); x >= 0; x = text.indexOf("\n", x + 1)) lines.push(x + 1);
    }
    let lo = 0;
    let hi = lines.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lines[mid]! <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };

  const out: FunctionPrint[] = [];
  for (const [open, name] of [...found].sort((a, b) => a[0] - b[0])) {
    const close = match[open]!;
    if (close < 0) continue;
    const tokens = close - open - 1;
    if (tokens < minTokens) continue;
    // Grams wholly inside the body: they start at or after open + 1 and end before close.
    const first = at[open + 1]!;
    const last = at[close]! - K + 1;
    out.push({
      name,
      line: lineOf(t.start[open]!),
      endLine: lineOf(t.start[close]!),
      tokens,
      prints: printsIn(grams, picked, first, Math.max(first, last)),
    });
  }
  return out;
}
