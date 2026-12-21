import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist");
const write = (root: string, rel: string, text: string) => {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), text);
};

let root: string;
test.beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "repomind-e2e-"));
  write(root, "package.json", JSON.stringify({ name: "demo", main: "src/main.ts" }));
  write(root, "src/main.ts", 'import { total } from "./cart";\nexport const run = total;\n');
  write(root, "src/cart.ts", 'import { cents } from "./money";\nexport const total = cents(2);\n');
  write(root, "src/money.ts", "export const cents = (n: number) => n * 100;\n");
});
test.afterEach(() => rmSync(root, { recursive: true, force: true }));

test.describe("repomind open", () => {
  let child: ChildProcess;
  let link = "";
  test.beforeEach(async () => {
    child = spawn(process.execPath, [path.join(DIST, "cli.js"), root, "--no-open", "--port", "0"], {
      env: { ...process.env, NO_COLOR: "1" },
      stdio: ["ignore", "pipe", "inherit"],
    });
    link = await new Promise<string>((resolve, reject) => {
      let out = "";
      child.stdout!.setEncoding("utf8").on("data", (c: string) => {
        out += c;
        const m = /Map (http:\S+)/.exec(out);
        if (m) resolve(m[1]!);
      });
      child.once("exit", (code) => reject(new Error(`repomind exited with ${code}: ${out}`)));
    });
  });
  test.afterEach(async () => {
    const gone = new Promise((r) => child.once("exit", r));
    child.kill("SIGTERM");
    await gone;
  });

  test("draws the map, shows a file's source, and follows edits", async ({ page }) => {
    const outside: string[] = [];
    const errors: string[] = [];
    page.on("request", (r) => {
      if (!/^(http:\/\/127\.0\.0\.1|data:|blob:)/.test(r.url())) outside.push(r.url());
    });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(link);
    await expect(page.getByText("watching")).toBeVisible();
    expect(page.url()).not.toContain("token=");
    await expect(page.getByText("3 files").first()).toBeVisible();
    const box = page.getByRole("button", { name: /cart\.ts/ }).first();
    await expect(box).toBeVisible();

    await box.click();
    await expect(page.getByRole("button", { name: /open file|open in editor/i })).toBeVisible();
    const peek = page.getByRole("button", { name: /source/i }).first();
    await peek.click();
    await expect(page.getByText("export const total = cents(2);")).toBeVisible();

    write(root, "src/receipt.ts", 'import { total } from "./cart";\nexport const receipt = total;\n');
    await expect(page.getByRole("button", { name: /receipt\.ts/ }).first()).toBeVisible({ timeout: 10_000 });
    // Works offline: nothing is loaded from another host.
    expect(outside).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("asks for the link when the token is missing", async ({ page }) => {
    await page.goto(new URL("/", link).toString());
    await expect(page.getByText(/access token/)).toBeVisible();
  });
});

test("the same bundle opens a graph.json without a server API", async ({ page }) => {
  const graph = path.join(root, "graph.json");
  await new Promise<void>((resolve, reject) =>
    spawn(process.execPath, [path.join(DIST, "cli.js"), "export", root, "--out", graph], { stdio: "ignore" }).once("exit", (c) =>
      c === 0 ? resolve() : reject(new Error(`export exited with ${c}`)),
    ),
  );
  const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
  const server: Server = createServer((req, res) => {
    const name = (req.url ?? "/").split("?")[0]!;
    const file = name === "/graph.json" ? graph : path.join(DIST, "app", name === "/" ? "index.html" : name);
    if (!existsSync(file)) return void res.writeHead(404).end();
    res.writeHead(200, { "content-type": types[path.extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  try {
    await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
    await expect(page.getByRole("button", { name: /cart\.ts/ }).first()).toBeVisible();
  } finally {
    server.close();
  }
});
