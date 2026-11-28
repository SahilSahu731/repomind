import assert from "node:assert/strict";
import test from "node:test";
import { getCallbackPath } from "./authCallback";

test("login preserves relative and absolute same-site return paths", () => {
  const origin = "https://repomind.example";
  for (const path of ["/", "/user/dashboard?repoUrl=owner%2Frepo", "/api/ext/auth/callback?state=abc"]) {
    assert.equal(getCallbackPath(path, origin), path);
    assert.equal(getCallbackPath(origin + path, origin), path);
  }
  for (const invalid of [null, "/login?error=Callback", "//other.example", "https://other.example/return"]) {
    assert.equal(getCallbackPath(invalid, origin), "/user/dashboard");
  }
});
