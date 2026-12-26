/**
 * The example shop with its events route moved and a `basePath`, in a real
 * browser: what `EventsProvider` is for. The copy is made and built here, in
 * e2e/.moved, so that the example stays what most apps are.
 */
import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, type Browser } from "playwright-core";

const FROM = fileURLToPath(new URL("../examples/shop", import.meta.url));
const DIR = fileURLToPath(new URL(".moved", import.meta.url));
const NEXT = "node_modules/next/dist/bin/next";
const SITE = "http://localhost:3193";

let browser: Browser;
let shop: ChildProcess;

function change(file: string, from: string, to: string): void {
  const text = readFileSync(path.join(DIR, file), "utf8");
  assert.ok(text.includes(from), `${file} no longer has: ${from}`);
  writeFileSync(path.join(DIR, file), text.replace(from, () => to));
}

before(async () => {
  rmSync(DIR, { recursive: true, force: true });
  const left = new Set(["node_modules", ".next", ".docs", "tsconfig.tsbuildinfo"]);
  cpSync(FROM, DIR, { recursive: true, filter: (from) => !left.has(path.relative(FROM, from)) });
  symlinkSync(path.join(FROM, "node_modules"), path.join(DIR, "node_modules"));
  mkdirSync(path.join(DIR, "app/api/shop-events"));
  renameSync(path.join(DIR, "app/api/intent-search/route.ts"), path.join(DIR, "app/api/shop-events/route.ts"));
  rmSync(path.join(DIR, "app/api/intent-search"), { recursive: true });
  change("next.config.ts", "export default {}", 'export default { basePath: "/shop" }');
  change("app/layout.tsx", "<body>{children}</body>", '<body><EventsProvider path="/shop/api/shop-events">{children}</EventsProvider></body>');
  change("app/layout.tsx", 'import "./styles.css";', 'import { EventsProvider } from "@intent-search/nextjs/client";\nimport "./styles.css";');
  execFileSync(process.execPath, [NEXT, "build"], { cwd: DIR, stdio: ["ignore", "ignore", "inherit"] });
  shop = spawn(process.execPath, [NEXT, "start", "-p", new URL(SITE).port], { cwd: DIR, stdio: "ignore" });
  for (let i = 0; i < 100; i++) {
    if (await fetch(`${SITE}/shop`).then((r) => r.ok, () => false)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  browser = await chromium.launch({ channel: "chrome" });
});
after(async () => {
  await browser?.close();
  shop?.kill();
  rmSync(DIR, { recursive: true, force: true });
});

test("a button and a link both tell the route where it is now", async () => {
  const page = await (await browser.newContext()).newPage();
  const told: { path: string; type: string; status: number }[] = [];
  page.on("response", (reply) => {
    const request = reply.request();
    const { pathname } = new URL(reply.url());
    if (request.method() !== "POST" || !pathname.includes("/api/")) return;
    told.push({ path: pathname, type: request.postDataJSON().events[0].type, status: reply.status() });
  });
  const heard = async (count: number) => {
    for (let i = 0; i < 50 && told.length < count; i++) await page.waitForTimeout(100);
    return told;
  };
  await page.goto(`${SITE}/shop?q=boots`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Add to cart" }).first().click();
  await heard(1);
  await page.locator("article h3").first().click();
  await page.waitForURL(/product/);
  assert.deepEqual(await heard(2), [
    { path: "/shop/api/shop-events", type: "add_to_cart", status: 204 },
    { path: "/shop/api/shop-events", type: "click", status: 204 },
  ]);
});
