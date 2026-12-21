import { describe, expect, it, vi } from "vitest";
import { buildEvent, detectSource, eventUrl, isMapPath, pageviewProperties, track } from "./analytics";

describe("analytics (RM-0614)", () => {
  it("never sends private repo names or paths", () => {
    const send = vi.fn();
    const ctx = { repo: { owner: "acme", name: "secret", isPrivate: true } };
    track("map_action", { action: "select", path: "src/secret/plan.ts", file: "x.ts", note: "acme/secret", nodes: 12 }, ctx, send);
    expect(send).toHaveBeenCalledTimes(1);
    const sent = JSON.stringify(send.mock.calls[0]![0]);
    expect(sent).not.toContain("acme");
    expect(sent).not.toContain("secret");
    expect(sent).not.toContain("plan.ts");
    expect(send.mock.calls[0]![0].properties).toEqual({ action: "select", nodes: 12, private: true });
  });

  it("tags public events with the repo", () => {
    expect(buildEvent("map_viewed", { ms_to_map: 900 }, { repo: { owner: "honojs", name: "hono", isPrivate: false } })?.properties).toEqual({
      ms_to_map: 900,
      repo: "honojs/hono",
      private: false,
    });
  });

  it("rejects unknown events", () => {
    expect(buildEvent("nope" as never, {}, {})).toBeNull();
  });

  it("detects the source from ?ref= and the referrer", () => {
    expect(detectSource("?ref=share", "https://github.com/x")).toBe("share");
    expect(detectSource("", "https://github.com/honojs/hono")).toBe("github");
    expect(detectSource("", "https://www.reddit.com/r/x")).toBe("reddit.com");
    expect(detectSource("", "")).toBe("direct");
  });
});

describe("funnel events (RM-0807)", () => {
  it("treats two-segment paths outside /-/ as maps", () => {
    expect(isMapPath("/honojs/hono")).toBe(true);
    expect(isMapPath("/honojs/hono/blob/main/src/index.ts")).toBe(true);
    expect(isMapPath("/-/docs/faq")).toBe(false);
    expect(isMapPath("/explore")).toBe(false);
    expect(isMapPath("/")).toBe(false);
  });

  it("sends no URL with a map pageview, and names other pages", () => {
    expect(pageviewProperties("/acme/secret", "", "")).toEqual({ page_type: "map", source: "direct", $current_url: null });
    expect(pageviewProperties("/", "?ref=embed", "")).toEqual({ page_type: "landing", source: "embed" });
    expect(pageviewProperties("/-/docs/faq", "", "")).toEqual({ page_type: "docs", source: "direct" });
    expect(pageviewProperties("/explore", "", "https://www.google.com/")).toEqual({ page_type: "explore", source: "google.com" });
  });

  it("never attaches the page URL to private-repo events or opted-out events", () => {
    const href = "https://repomind.dev/acme/secret";
    expect(eventUrl({ private: true }, href)).toBeUndefined();
    expect(eventUrl({ private: false, $current_url: null }, href)).toBeUndefined();
    expect(eventUrl({ private: false }, href)).toBe(href);
    // End to end: a private map event built by track() carries no URL.
    const payload = buildEvent("map_action", { action: "open" }, { repo: { owner: "acme", name: "secret", isPrivate: true } })!;
    expect(eventUrl(payload.properties, href)).toBeUndefined();
  });

  it("accepts the landing and explore events", () => {
    for (const e of ["$pageview", "install_cta_clicked", "repo_submitted", "explore_card_clicked"] as const)
      expect(buildEvent(e, {}, {})).not.toBeNull();
  });
});
