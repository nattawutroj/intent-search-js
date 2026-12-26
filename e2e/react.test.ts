/**
 * The React example in a real browser, with no server between it and the API:
 * `bun run e2e`, after `vite build` in examples/react.
 */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "playwright-core";

const DIR = fileURLToPath(new URL("../examples/react", import.meta.url));
const APP = "http://localhost:3191";
let browser: Browser;
let app: ChildProcess;

before(async () => {
  app = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--port", "3191", "--strictPort"], { cwd: DIR, stdio: "ignore" });
  for (let i = 0; i < 100; i++) {
    if (await fetch(APP).then((r) => r.ok, () => false)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  browser = await chromium.launch({ channel: "chrome" });
});
after(async () => {
  await browser?.close();
  app?.kill();
});

async function open(path: string) {
  const page = await (await browser.newContext()).newPage();
  const asked: { size: number; from: number; counts: unknown; query?: string }[] = [];
  const errors: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/v1/search") && request.method() === "POST") asked.push(request.postDataJSON());
  });
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(APP + path);
  await settled(page);
  return { page, asked, errors };
}
const settled = (page: Page) => page.waitForFunction(() => document.querySelector("main")?.getAttribute("aria-busy") === "false" && document.querySelector("[aria-busy=true]") === null);
const total = async (page: Page) => Number(await page.locator("output").innerText());
const query = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams);
/** A free plan's client key takes five searches a second from one visitor. */
const breathe = () => new Promise((resolve) => setTimeout(resolve, 700));

test("the address is the search, and typing changes both", async () => {
  const { page, asked, errors } = await open("/?q=fleece&brand=Altus");
  assert.equal(asked.length, 1);
  assert.equal(await page.getByRole("searchbox").inputValue(), "fleece");
  assert.equal(await page.getByRole("checkbox", { name: /Altus/ }).isChecked(), true);
  await breathe();
  await page.getByRole("searchbox").fill("tent");
  await page.waitForURL(/q=tent/);
  await settled(page);
  assert.deepEqual(query(page), { q: "tent", brand: "Altus" });
  assert.equal(asked.at(-1)!.query, "tent");
  assert.equal(asked.length, 2);
  await breathe();
  await page.goBack().catch(() => {});
  assert.deepEqual(errors, []);
});

test("ticks, an order, a slider and the back button", async () => {
  await breathe();
  const { page, asked, errors } = await open("/?q=rain+jacket");
  assert.equal(await total(page), 40);
  await page.getByRole("checkbox", { name: /Merra/ }).click();
  await page.waitForURL(/brand=Merra/);
  await settled(page);
  assert.equal(await total(page), 8);
  await breathe();
  await page.getByRole("button", { name: "Best match first" }).click();
  await page.waitForURL(/sort=price/);
  await settled(page);
  await breathe();
  await page.goBack();
  await settled(page);
  assert.deepEqual(query(page), { q: "rain jacket", brand: "Merra" });
  await breathe();
  const before = asked.length;
  await page.locator("input[type=range]").focus();
  for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowLeft");
  await page.waitForURL(/price=/);
  await settled(page);
  assert.ok(asked.length - before <= 2, `${asked.length - before} searches for one move of the slider`);
  await breathe();
  await page.getByRole("button", { name: "Clear all" }).click();
  await settled(page);
  assert.equal(await total(page), 40);
  assert.deepEqual(errors, []);
});

test("more is added below, asked for once, and still there after a reload", async () => {
  await breathe();
  const { page, asked, errors } = await open("/?q=rain+jacket");
  assert.equal(await page.locator("ol > li").count(), 12);
  await breathe();
  await page.getByRole("button", { name: "Load more" }).click();
  await page.waitForFunction(() => document.querySelectorAll("ol > li").length === 24);
  await settled(page);
  assert.equal(asked.length, 2);
  assert.deepEqual([asked[1]!.from, asked[1]!.size, asked[1]!.counts], [12, 12, false]);
  assert.deepEqual(await page.locator("ol > li").evaluateAll((all) => all.map((one) => Number(one.getAttribute("data-position")))), Array.from({ length: 24 }, (_, i) => i + 1));
  await breathe();
  await page.reload();
  await settled(page);
  assert.equal(await page.locator("ol > li").count(), 24);
  assert.deepEqual(errors, []);
});

test("suggestions and similar records", async () => {
  await breathe();
  const { page, errors } = await open("/");
  await page.getByRole("searchbox").pressSequentially("fle", { delay: 60 });
  await page.locator(".suggestion").first().click();
  await page.waitForURL(/q=fle/);
  await settled(page);
  await breathe();
  await page.getByRole("button", { name: "Similar" }).first().click();
  await page.locator(".similar li").first().waitFor();
  assert.equal(await page.locator(".similar li").count(), 3);
  assert.deepEqual(errors, []);
});

test("a result that is opened is told by the browser, as the guest who searched", async () => {
  await breathe();
  const { page, asked, errors } = await open("/?q=fleece");
  const told: any[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/v1/events") && request.method() === "POST") told.push(...request.postDataJSON().events);
  });
  const replies: number[] = [];
  page.on("response", (response) => void (response.url().endsWith("/v1/events") && response.request().method() === "POST" && replies.push(response.status())));
  const guest = (asked[0] as any).anonymous_id;
  assert.match(guest, /^[0-9a-f-]{36}$/);
  assert.equal((await page.context().cookies()).find((cookie) => cookie.name === "intent_search_guest")?.value, guest);
  await breathe();
  await page.locator("ol > li a").nth(1).click();
  await page.getByRole("button", { name: "Add to cart" }).nth(1).click();
  await page.waitForTimeout(600);
  assert.deepEqual(told.map((event) => [event.type, event.position, event.anonymous_id, typeof event.query_id]), [["click", 2, guest, "string"], ["add_to_cart", 2, guest, "string"]]);
  assert.deepEqual(replies, [200, 200]);
  assert.deepEqual(errors, []);
});
