/**
 * Helpers for text that came from a repository (file names, package names).
 * Every renderer routes such text through one of these (07 §4.3, T8, T9).
 */

// C0/C1 controls, line/paragraph separators, and bidi overrides ("Trojan Source").
// Built from code points so no editor or formatter can turn the escapes into literal characters.
const range = (from: number, to: number): string =>
  `\\u${from.toString(16).padStart(4, "0")}-\\u${to.toString(16).padStart(4, "0")}`;
const CONTROL = new RegExp(
  `[${range(0x00, 0x1f)}${range(0x7f, 0x9f)}${range(0x2028, 0x2029)}${range(0x202a, 0x202e)}${range(0x2066, 0x2069)}]`,
  "g",
);
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** Removes control characters and replaces unpaired surrogates (both are invalid or invisible in XML). */
export function stripControl(value: string): string {
  return value.replace(CONTROL, "").replace(LONE_SURROGATE, String.fromCharCode(0xfffd));
}

const XML_ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

/** Safe inside SVG/XML text and attribute values: strips control characters and escapes `& < > " '`. */
export function escapeXml(value: string): string {
  return stripControl(value).replace(/[&<>"']/g, (ch) => XML_ESCAPES[ch]!);
}

/**
 * A Mermaid node label body (to go between double quotes): characters outside `[A-Za-z0-9_ ./@-]`
 * become Mermaid entity codes, so a label can never close its quotes or inject syntax (05 §4.4).
 */
export function mermaidLabel(value: string): string {
  let out = "";
  for (const ch of stripControl(value)) {
    if (/^[A-Za-z0-9_ ./@-]$/.test(ch)) out += ch;
    else if (ch === '"') out += "#quot;";
    else out += `#${ch.codePointAt(0)};`;
  }
  return out;
}

/** A Graphviz double-quoted string body. */
export function dotString(value: string): string {
  return stripControl(value).replace(/[\\"]/g, (ch) => `\\${ch}`);
}
