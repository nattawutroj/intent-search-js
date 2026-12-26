/**
 * The example shop in a real browser: `bun run e2e`, after `next build` in
 * examples/shop and with a dataset in its .env.local. Uses the Chrome that is
 * installed.
 *
 * The shop is started here, and calls the API through a proxy that counts what
 * it asks and can be told to fail.
 */
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";

const DIR = fileURLToPath(new URL("../examples/shop", import.meta.url));
const API = parseEnv(readFileSync(`${DIR}/.env.local`, "utf8")).INTENT_SEARCH_URL ?? "https://api.intent-search.dev";
const PORT = 3190;
const SHOP = `http://localhost:${PORT}`;

let browser: Browser;
let shop: ChildProcess;
let proxy: Server;
/** What the shop's server asked the API, as `POST /v1/search`, with what it sent and was told. */
let served: string[] = [];
let calls: { route: string; share: string | undefined; body: any; reply: any }[] = [];
let broken: number | null = null;

before(async () => {
  proxy = createServer(async (request, response) => {
    served.push(`${request.method} ${request.url}`);
    if (broken !== null) return response.writeHead(broken, { "content-type": "application/json" }).end('{"error":"told to fail","code":"unavailable","request_id":"req_e2e"}');
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const { host: _, connection: __, "content-length": ___, ...headers } = request.headers;
    const sent = Buffer.concat(chunks);
    const reply = await fetch(API + request.url, { method: request.method!, headers: headers as Record<string, string>, ...(chunks.length > 0 ? { body: sent } : {}) });
    const text = await reply.text();
    calls.push({ route: `${request.method} ${request.url}`, share: request.headers["x-end-user"] as string | undefined, body: sent.length > 0 ? JSON.parse(sent.toString()) : null, reply: JSON.parse(text) });
    response.writeHead(reply.status, { "content-type": reply.headers.get("content-type") ?? "application/json" }).end(text);
  });
  await new Promise<void>((ready) => proxy.listen(0, ready));
  const { port } = proxy.address() as { port: number };
  shop = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(PORT)], {
    cwd: DIR,
    env: { ...process.env, INTENT_SEARCH_URL: `http://localhost:${port}` },
    stdio: "ignore",
  });
  for (let i = 0; i < 100; i++) {
    if (await fetch(SHOP).then((r) => r.ok, () => false)) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  browser = await chromium.launch({ channel: "chrome" });
});
after(async () => {
  await browser?.close();
  shop?.kill();
  proxy?.closeAllConnections();
  proxy?.close();
});
beforeEach(() => {
  served = [];
  calls = [];
  broken = null;
});

async function open(path: string, options: BrowserContextOptions = {}): Promise<{ page: Page; errors: string[] }> {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.goto(SHOP + path, { waitUntil: "networkidle" });
  return { page, errors };
}

const searches = () => served.filter((asked) => asked === "POST /v1/search").length;

const query = (page: Page) => Object.fromEntries(new URL(page.url()).searchParams);
const box = (page: Page) => page.getByRole("searchbox");
const total = async (page: Page) => Number.parseInt(await page.locator("[data-state] span").first().innerText(), 10);

test("a page full of filter links searches once", async () => {
  const { page, errors } = await open("/");
  assert.ok((await page.getByRole("link").count()) > 60);
  // Next.js fetches ahead for the links in view. None of that may reach the API: each would be a search on the plan.
  await page.mouse.wheel(0, 3000);
  await page.waitForLoadState("networkidle");
  assert.deepEqual(served, ["POST /v1/search"]);
  assert.deepEqual(errors, []);
});

test("the page follows what is typed, and the box keeps its focus", async () => {
  const { page, errors } = await open("/?brand=Merra");
  await box(page).click();
  await page.keyboard.type("rain jacket", { delay: 40 });
  await page.waitForURL(/q=rain/);
  await page.waitForFunction(() => document.querySelector("[aria-busy=true]") === null);
  assert.deepEqual(query(page), { q: "rain jacket", brand: "Merra" });
  assert.equal(await total(page), 8);
  assert.equal(await box(page).inputValue(), "rain jacket");
  assert.equal(await box(page).evaluate((element) => element === document.activeElement), true);
  await page.keyboard.type("s");
  await page.waitForURL(/q=rain\+jackets/);
  assert.deepEqual(errors, []);
});

test("a value is ticked and taken off by its link, and the back button undoes it", async () => {
  const { page } = await open("/?q=fleece");
  await page.getByRole("link", { name: /^Altus \d/ }).click();
  await page.waitForURL(/brand=Altus/);
  assert.deepEqual(query(page), { q: "fleece", brand: "Altus" });
  await page.getByRole("link", { name: "Altus ×" }).click();
  await page.waitForURL((url) => !url.searchParams.has("brand"));
  await page.goBack();
  await page.waitForURL(/brand=Altus/);
  await page.getByRole("link", { name: "Clear all" }).click();
  await page.waitForURL((url) => !url.searchParams.has("brand"));
  assert.deepEqual(query(page), { q: "fleece" });
});

test("the last tick leaves a plain address", async () => {
  const { page } = await open("/?brand=Altus");
  await page.getByRole("link", { name: "Clear all" }).click();
  await page.waitForURL((url) => !url.searchParams.has("brand"));
  assert.equal(new URL(page.url()).pathname, "/");
  assert.equal(await total(page), 240);
});

test("the box follows a link and the back button", async () => {
  const { page } = await open("/?q=boots");
  await box(page).fill("tent");
  await box(page).press("Enter");
  await page.waitForURL(/q=tent/);
  await page.goBack();
  await page.waitForURL(/q=boots/);
  await page.waitForFunction(() => (document.querySelector("input[type=search]") as HTMLInputElement).value === "boots");
});

test("a slider moves at once and asks once", async () => {
  const { page } = await open("/");
  const slider = page.locator("input[type=range]");
  await slider.focus();
  for (let i = 0; i < 15; i++) await page.keyboard.press("ArrowLeft");
  const shown = await slider.inputValue();
  await page.waitForURL(/price=/);
  await page.waitForFunction(() => document.querySelector("[aria-busy=true]") === null);
  assert.equal(query(page).price, `*-${shown}`);
  assert.equal(await slider.inputValue(), shown);
  assert.ok(searches() <= 3, `${searches()} searches`);
});

test("suggestions come from the browser's own key", async () => {
  const { page } = await open("/");
  await box(page).click();
  await page.keyboard.type("fle", { delay: 60 });
  await page.locator(".suggest button").first().waitFor();
  await page.locator(".suggest button").first().click();
  await page.waitForURL(/q=fle/);
  assert.equal(await page.locator(".suggest").count(), 0);
});

test("a box on another page waits for Enter, and takes the search to the results", async () => {
  const { page, errors } = await open("/?brand=Merra");
  await page.locator("article h3").first().click();
  await page.waitForURL(/product/);
  const before = searches();
  await box(page).click();
  await page.keyboard.type("rain jacket", { delay: 20 });
  await page.waitForTimeout(600);
  assert.match(page.url(), /product/);
  assert.equal(searches(), before);
  await page.keyboard.press("Enter");
  await page.waitForURL(/q=rain/);
  assert.equal(new URL(page.url()).pathname, "/");
  assert.deepEqual(query(page), { q: "rain jacket" });
  assert.deepEqual(errors, []);
});

test("a price is typed with no JavaScript, and so is a search from another page", async () => {
  const { page } = await open("/?q=rain+jacket&brand=Merra", { javaScriptEnabled: false });
  await page.getByLabel("Highest price").fill("100");
  await page.getByRole("button", { name: "Set" }).click();
  await page.waitForURL(/price/);
  assert.deepEqual(lastSearch().body.filters, { brand: ["Merra"], price: [{ lte: 100 }] });
  assert.equal(await page.getByLabel("Highest price").inputValue(), "100");
  // The links are written the short way again.
  assert.match((await page.getByRole("link", { name: "Lowest price" }).getAttribute("href"))!, /price=\*-100/);
  await page.locator("article h3").first().click();
  await page.waitForURL(/product/);
  await box(page).fill("fleece");
  await page.getByRole("button", { name: "Search" }).click();
  await page.waitForURL(/q=fleece/);
  assert.equal(new URL(page.url()).pathname, "/");
});

test("everything but the slider works with no JavaScript", async () => {
  const { page } = await open("/", { javaScriptEnabled: false });
  await box(page).fill("rain jacket");
  await page.getByRole("button", { name: "Search" }).click();
  await page.waitForURL(/q=rain/);
  assert.equal(await total(page), 40);
  await page.getByRole("link", { name: /^Merra \d/ }).click();
  await page.waitForURL(/brand=Merra/);
  assert.equal(await total(page), 8);
  await box(page).fill("fleece");
  await page.getByRole("button", { name: "Search" }).click();
  await page.waitForURL(/q=fleece/);
  assert.deepEqual(query(page), { q: "fleece", brand: "Merra" });
  await page.getByRole("link", { name: "Clear all" }).click();
  assert.deepEqual(query(page), { q: "fleece" });
});

test("more results are added under the ones there", async () => {
  const { page } = await open("/?q=rain+jacket");
  assert.equal(await page.locator("article").count(), 24);
  await page.getByRole("link", { name: "Load more" }).click();
  await page.waitForFunction(() => document.querySelectorAll("article").length === 40);
  assert.equal(await page.getByRole("link", { name: "Load more" }).count(), 0);
});

test("a search that cannot be made is drawn, and not a broken page", async () => {
  broken = 503;
  const { page } = await open("/?q=boots");
  assert.equal(await page.locator("[data-state]").getAttribute("data-state"), "unavailable");
  assert.equal(await box(page).inputValue(), "boots");
  broken = null;
  await page.reload();
  assert.equal(await page.locator("[data-state]").getAttribute("data-state"), "ok");
});

// -- what people do ------------------------------------------------------------------

/** The events the API was sent so far, once there are as many. */
async function sentEvents(count: number): Promise<{ event: any; reply: any }[]> {
  for (let i = 0; i < 50; i++) {
    const sent = calls.filter((call) => call.route === "POST /v1/events").flatMap((call) => call.body.events.map((event: unknown) => ({ event, reply: call.reply })));
    if (sent.length >= count) return sent;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`${count} events were expected, and the API has ${JSON.stringify(calls.map((call) => call.route))}`);
}
const lastSearch = () => calls.filter((call) => call.route === "POST /v1/search").at(-1)!;
const guestOf = async (page: Page) => (await page.context().cookies()).find((cookie) => cookie.name === "intent_search_guest");
const person = ({ user_id, anonymous_id }: any) => ({ user_id, anonymous_id });

test("opening a result is told with the search it came from, and the guest is known after that", async () => {
  const { page, errors } = await open("/?q=boots");
  assert.equal(await guestOf(page), undefined);
  const { reply } = lastSearch();
  assert.deepEqual(person(lastSearch().body), { user_id: undefined, anonymous_id: undefined });
  await page.locator("article h3").nth(1).click();
  await page.waitForURL(/product/);
  const { event } = (await sentEvents(1))[0]!;
  assert.deepEqual([event.type, event.document_id, event.query_id, event.position], ["click", reply.hits[1].id, reply.query_id, 2]);
  const cookie = (await guestOf(page))!;
  assert.equal(cookie.value, event.anonymous_id);
  assert.deepEqual([cookie.httpOnly, cookie.sameSite, cookie.path], [true, "Lax", "/"]);
  assert.ok(cookie.expires - Date.now() / 1000 > 89 * 86_400);
  await page.goto(SHOP + "/?q=tent");
  assert.equal(lastSearch().body.anonymous_id, cookie.value);
  assert.deepEqual(errors, []);
});

test("each visitor uses up a share of the key's rate of their own", async () => {
  const from = async (address: string) => {
    const { page } = await open("/?q=boots", { extraHTTPHeaders: { "x-forwarded-for": address } });
    return { page, share: lastSearch().share! };
  };
  const one = await from("203.0.113.7");
  const other = await from("203.0.113.8");
  assert.match(one.share, /^[0-9a-f]{32}$/);
  assert.notEqual(one.share, other.share);
  assert.equal((await from("203.0.113.7")).share, one.share);
  // A guest keeps their share when their address changes.
  await one.page.getByRole("button", { name: "Add to cart" }).first().click();
  await sentEvents(1);
  await one.page.goto(SHOP + "/?q=tent");
  const known = lastSearch().share;
  await one.page.context().setExtraHTTPHeaders({ "x-forwarded-for": "198.51.100.1" });
  await one.page.goto(SHOP + "/?q=lamp");
  assert.equal(lastSearch().share, known);
});

test("a new tab counts, and a double click counts once", async () => {
  const { page } = await open("/?q=boots");
  await page.locator("article h3").first().click({ button: "middle" });
  assert.equal((await sentEvents(1)).length, 1);
  await page.locator("article h3").nth(2).dblclick();
  await page.waitForURL(/product/);
  assert.equal((await sentEvents(2)).length, 2);
  await page.waitForTimeout(500);
  assert.equal((await sentEvents(2)).length, 2);
});

test("a purchase is sent by the server, and finds the guest's own search", async () => {
  const { page, errors } = await open("/?q=boots");
  const query = lastSearch().reply.query_id;
  await page.getByRole("button", { name: "Add to cart" }).first().click();
  const { event: added } = (await sentEvents(1))[0]!;
  assert.deepEqual([added.type, added.query_id, added.currency], ["add_to_cart", query, "USD"]);
  await page.locator("article h3").first().click();
  await page.waitForURL(/product/);
  await page.getByRole("button", { name: "Buy now" }).click();
  await page.waitForURL(/bought/);
  const { event, reply } = (await sentEvents(3)).at(-1)!;
  assert.deepEqual([event.type, event.anonymous_id, event.query_id], ["purchase", added.anonymous_id, undefined]);
  assert.equal(reply.matched, 1);
  assert.deepEqual(errors, []);
});

test("a guest whose first act is a server action is somebody from then on", async () => {
  const { page } = await open("/");
  // Not by its link, which would tell that it was opened.
  await page.goto(SHOP + (await page.locator("article a").first().getAttribute("href")));
  assert.equal(await guestOf(page), undefined);
  await page.getByRole("button", { name: "Buy now" }).click();
  await page.waitForURL(/bought/);
  const { event } = (await sentEvents(1))[0]!;
  assert.equal(event.type, "purchase");
  assert.equal((await guestOf(page))?.value, event.anonymous_id);
});

test("signing in takes the guest's history along, and the search is then about the customer", async () => {
  const { page } = await open("/?q=boots");
  await page.getByRole("button", { name: "Add to cart" }).first().click();
  const { event } = (await sentEvents(1))[0]!;
  const customer = `customer-${Date.now()}`;
  await page.getByLabel("Customer id").fill(customer);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByText(customer).waitFor();
  const joined = calls.find((call) => call.route === `POST /v1/users/${customer}/join`)!;
  assert.equal(joined.body.anonymous_id, event.anonymous_id);
  assert.equal(joined.reply.joined, 1);
  assert.equal(await guestOf(page), undefined);
  assert.deepEqual(person(lastSearch().body), { user_id: customer, anonymous_id: undefined });
  await page.getByRole("button", { name: "Add to cart" }).first().click();
  assert.deepEqual(person((await sentEvents(2)).at(-1)!.event), { user_id: customer, anonymous_id: undefined });
  assert.equal(await guestOf(page), undefined);
});

test("a page cannot act for somebody else, nor say that something was sold", async () => {
  const { page } = await open("/");
  const tried = await page.evaluate(async () => {
    const send = async (event: object) => (await fetch("/api/intent-search", { method: "POST", body: JSON.stringify({ visit: crypto.randomUUID(), events: [event] }) })).status;
    return [await send({ type: "click", id: "p1", customId: "customer-1" }), await send({ type: "click", id: "p1", user_id: "customer-1" }), await send({ type: "purchase", id: "p1", eventId: "o1" })];
  });
  assert.deepEqual(tried, [400, 400, 400]);
  assert.ok(!served.includes("POST /v1/events"));
});

test("a page for everybody is built once, and its links are still counted", async () => {
  // A build more than five minutes old is drawn again behind the first visit. What is counted is the one after it.
  await fetch(`${SHOP}/new`);
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  served = [];
  const { page } = await open("/new");
  assert.equal(await page.locator("article").count(), 12);
  assert.equal(searches(), 0);
  await page.locator("article h3").first().click();
  await page.waitForURL(/product/);
  const { event } = (await sentEvents(1))[0]!;
  assert.deepEqual([event.type, event.group, event.position], ["click", "new", 1]);
});

test("an outage of the events is not the visitor's problem", async () => {
  const { page, errors } = await open("/?q=boots");
  broken = 503;
  await page.getByRole("button", { name: "Add to cart" }).first().click();
  await page.getByRole("button", { name: "In your cart" }).waitFor();
  await page.waitForTimeout(500);
  broken = null;
  const { event } = (await sentEvents(1))[0]!;
  assert.equal(event.type, "add_to_cart");
  assert.ok(errors.every((error) => error.includes("503")), errors.join());
});
