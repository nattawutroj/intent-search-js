import { describe, expect, test } from "bun:test";
import { createClient, createEvents, type GuestOptions, type SearchEvent } from "@intent-search/core";
import { guestRule, isGuestId, newId, receiveEvents, type GuestRule, type ReceiveOptions } from "@intent-search/core/internal";

/** A client whose API keeps what it was asked, and answers that everything was new. */
function heard(status = 200) {
  const asked: { path: string; body: any }[] = [];
  const client = createClient({
    key: "k",
    url: "http://api.test",
    retries: 0,
    fetch: (async (url: string, init: RequestInit) => {
      const body = init.body === undefined ? undefined : JSON.parse(String(init.body));
      asked.push({ path: new URL(url).pathname, body });
      if (status !== 200) return Response.json({ error: "no", code: "unavailable", request_id: "r" }, { status });
      return Response.json(body.events ? { received: body.events.length, stored: body.events.length } : { id: "c", anonymous_id: "g", joined: 3 });
    }) as unknown as typeof fetch,
  });
  return { client, asked, events: () => asked.flatMap((one) => one.body.events ?? []) };
}

const visit = newId();
const known = newId();
const click = { type: "click", id: "7", queryId: "q1", position: 3, group: "shoes", eventId: "e1" };

async function post(
  body: unknown,
  { customId = null, guest = guestRule(), headers = {}, how, status }: { customId?: string | null; guest?: GuestRule; headers?: Record<string, string>; how?: ReceiveOptions; status?: number } = {},
) {
  const api = heard(status);
  const request = new Request("http://shop.test/api/intent-search", { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
  const reply = await receiveEvents(request, api.client, customId, guest, how);
  return { status: reply.status, cookie: reply.headers.get("set-cookie"), text: await reply.text(), events: api.events() };
}

describe("events from a page", () => {
  test("a new guest is given a cookie, and the event is theirs", async () => {
    const got = await post({ visit, events: [click] });
    expect(got.status).toBe(204);
    expect(got.events).toEqual([{ event_id: "e1", type: "click", document_id: "7", query_id: "q1", position: 3, group: "shoes", anonymous_id: visit }]);
    expect(got.cookie).toBe(`intent_search_guest=${visit}; Path=/; Max-Age=7776000; SameSite=Lax; HttpOnly`);
  });

  test("a guest who has the cookie stays who they were, and it is renewed", async () => {
    const got = await post({ visit, events: [click] }, { headers: { cookie: `a=1; intent_search_guest=${known}; b=2`, "x-forwarded-proto": "https" } });
    expect(got.events[0].anonymous_id).toBe(known);
    expect(got.cookie).toContain(known);
    expect(got.cookie).toContain("Secure");
  });

  test("a cookie somebody wrote by hand is not a guest", async () => {
    const got = await post({ visit, events: [click] }, { headers: { cookie: "intent_search_guest=customer-1" } });
    expect(got.events[0].anonymous_id).toBe(visit);
  });

  test("somebody signed in is who the session says, and gets no cookie", async () => {
    const got = await post({ visit, events: [click] }, { customId: "u1", headers: { cookie: `intent_search_guest=${known}` } });
    expect(got.events[0]).toMatchObject({ user_id: "u1" });
    expect(got.events[0].anonymous_id).toBeUndefined();
    expect(got.cookie).toBeNull();
  });

  test("memory keeps nothing, and false names nobody", async () => {
    const memory = await post({ visit, events: [click] }, { guest: guestRule("memory") });
    expect([memory.events[0].anonymous_id, memory.cookie]).toEqual([visit, null]);
    const off = await post({ visit, events: [click] }, { guest: guestRule(false) });
    expect([off.events[0].anonymous_id, off.cookie]).toEqual([undefined, null]);
  });

  test("a cookie is taken away once consent is", async () => {
    const got = await post({ visit, events: [click] }, { guest: guestRule({ keep: () => false, domain: "shop.test" }), headers: { cookie: `intent_search_guest=${known}` } });
    expect(got.cookie).toBe("intent_search_guest=; Path=/; Max-Age=0; SameSite=Lax; Domain=shop.test; HttpOnly");
    expect(got.events[0].anonymous_id).toBeUndefined();
  });

  test("a page cannot say who somebody is, nor sell anything", async () => {
    for (const extra of [{ customId: "u1" }, { guestId: known }, { user_id: "u1" }, { at: "2020-01-01" }]) {
      expect(await post({ visit, events: [{ ...click, ...extra }] })).toMatchObject({ status: 400, events: [] });
    }
    const bought = { type: "purchase", id: "7", eventId: "o1" };
    expect(await post({ visit, events: [bought] })).toMatchObject({ status: 400, events: [], text: expect.stringContaining("by your server") });
    expect((await post({ visit, events: [bought] }, { how: { accept: ["purchase"] } })).status).toBe(204);
  });

  test("another site's page is refused, and so is what is not an event", async () => {
    expect((await post({ visit, events: [click] }, { headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
    expect((await post({ visit, events: [click] }, { headers: { "sec-fetch-site": "same-origin" } })).status).toBe(204);
    for (const body of ["{", {}, null, { visit, events: [] }, { visit: "u1", events: [click] }, { visit, events: [null] }, { visit, events: [{ type: "view", id: "7" }] }, { visit, events: [{ type: "click" }] }, { visit, events: [{ ...click, id: { a: 1 } }] }, { visit, events: Array(21).fill(click) }]) {
      expect((await post(body)).status).toBe(400);
    }
    expect((await post("x".repeat(40_000))).status).toBe(413);
  });

  test("an API that is down is said to the page, which tries once more", async () => {
    expect(await post({ visit, events: [click] }, { status: 503 })).toMatchObject({ status: 503 });
  });
});

describe("events from a server", () => {
  test("says who each one is about, or asks who made the request", async () => {
    const api = heard();
    const events = createEvents(api.client, () => ({ guestId: known }));
    const report = await events.send([
      { type: "purchase", id: 7, eventId: "o1-1", customId: 42, price: 10, quantity: 2, currency: "USD" },
      { type: "convert", id: "8", eventId: "b1", guestId: visit, at: new Date("2026-12-26T00:00:00Z") },
      { type: "add_to_cart", id: "9", eventId: "c1" },
      { type: "click", id: "9", eventId: "c2", customId: null },
    ]);
    expect(report).toEqual({ received: 4, stored: 4, matched: 0, unknown: [], error: null });
    expect(api.events()).toEqual([
      { event_id: "o1-1", type: "purchase", document_id: "7", price: 10, quantity: 2, currency: "USD", user_id: "42" },
      { event_id: "b1", type: "convert", document_id: "8", at: "2026-12-26T00:00:00.000Z", anonymous_id: visit },
      { event_id: "c1", type: "add_to_cart", document_id: "9", anonymous_id: known },
      { event_id: "c2", type: "click", document_id: "9" },
    ]);
  });

  test("more than one request takes are sent in turn", async () => {
    const api = heard();
    const many = Array.from({ length: 2_500 }, (_, i): SearchEvent => ({ type: "purchase", id: "1", eventId: `o${i}` }));
    expect((await createEvents(api.client).send(many)).stored).toBe(2_500);
    expect(api.asked.map((one) => one.body.events.length)).toEqual([1_000, 1_000, 500]);
  });

  test("an outage is told and not thrown, because a sign-in or an order is going on", async () => {
    const down = createEvents(heard(503).client);
    expect(await down.send({ type: "purchase", id: "1", eventId: "o1" })).toMatchObject({ stored: 0, error: { status: 503, temporary: true } });
    expect(await down.join("u1", known)).toMatchObject({ joined: 0, error: { status: 503 } });
    await expect(createEvents(heard(401).client).join("u1", known)).rejects.toThrow();
  });

  test("a mistake is said before anything is sent", async () => {
    const api = heard();
    const events = createEvents(api.client);
    // @ts-expect-error a purchase without an id of its own is counted twice when it is sent twice
    await expect(events.send({ type: "purchase", id: "1" })).rejects.toThrow("eventId");
    await expect(events.send({ type: "click", id: "1", guestId: "somebody" })).rejects.toThrow("customId");
    // @ts-expect-error a click has no price
    const priced: SearchEvent = { type: "click", id: "1", price: 3 };
    // @ts-expect-error there are no types of your own
    const own: SearchEvent = { type: "view", id: "1" };
    expect([priced.id, own.id, api.asked.length]).toEqual(["1", "1", 0]);
  });

  test("join moves a guest", async () => {
    const api = heard();
    expect(await createEvents(api.client).join("u/1", known)).toEqual({ joined: 3, error: null });
    expect(api.asked).toEqual([{ path: "/v1/users/u%2F1/join", body: { anonymous_id: known } }]);
  });
});

test("consent is read when it is needed", async () => {
  const agreed = async () => true;
  const options: GuestOptions = { keep: async () => ((await agreed()) ? "cookie" : false) };
  expect(await guestRule(options).keep()).toBe("cookie");
  expect(() => guestRule({ days: 500 })).toThrow("400");
  expect(() => guestRule({ name: "a b" })).toThrow("cookie's name");
});

test("an id is made where randomUUID is missing", () => {
  const had = crypto.randomUUID;
  // @ts-expect-error a page opened over plain http
  crypto.randomUUID = undefined;
  try {
    const ids = new Set(Array.from({ length: 200 }, newId));
    expect(ids.size).toBe(200);
    expect([...ids].every(isGuestId)).toBe(true);
  } finally {
    crypto.randomUUID = had;
  }
});
