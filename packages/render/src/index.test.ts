import { describe, expect, it } from "vitest";
import { escapeXml } from "./index";

describe("@repomind/render smoke", () => {
  it("escapes repository-controlled text", () => {
    expect(escapeXml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&apos;&amp;&apos;&lt;/a&gt;");
  });
});
