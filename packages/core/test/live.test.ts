/**
 * The data side against a running API. Give it the service key of a dataset
 * made for this, because everything in the dataset is replaced:
 *
 *   INTENT_SEARCH_TEST_KEY=… bun test packages/core/test/live.test.ts
 */
import { beforeAll, describe, expect, test } from "bun:test";
import { compare, createClient, createEvents, createRecords, defineSchema, defineSource, IntentSearchError, pull, push, sync, TooManyMissing } from "@intent-search/core";
import { drawHits, newId } from "@intent-search/core/internal";

const key = process.env.INTENT_SEARCH_TEST_KEY ?? "";
const url = process.env.INTENT_SEARCH_URL;

const items = defineSchema(
  {
    name: { type: "text", search: true },
    kind: { type: "text", filter: true },
    part: { type: "text", optional: true },
    price: { type: "number", filter: true, sort: true, optional: true },
    path: { type: "tree", from: ["kind", "part"] },
  },
  { id: "sku", synonyms: [["sofa", "couch"]], origins: ["http://localhost:*"] },
);
const rows = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ sku: `s${i + from}`, name: `Chair ${i + from}`, kind: i % 2 ? "Garden" : "Home", part: "Seats", price: i, note: "kept" }));

describe.skipIf(key === "")("a dataset", () => {
  const client = createClient({ key: key || "none", url, timeout: 60_000, retries: 5 });
  const send = (list: object[], options = {}) => sync(client, defineSource(items, async () => list as ReturnType<typeof rows>), options);
  const total = async () => (await client.call("POST /v1/search", { size: 1 })).total;
  const records = createRecords(items, () => client);

  beforeAll(async () => {
    const { documents, id_field } = await client.call("GET /v1/schema");
    if (documents.stored > 0) {
      if (id_field !== "sku") throw new Error("the dataset of INTENT_SEARCH_TEST_KEY holds something else; use one made for this");
      const held = await send(rows(documents.stored), { delete: true, force: true });
      await records.remove(rows(held.records).map((row) => row.sku));
    }
  });

  test("push makes it what the schema says, and the second time there is nothing to do", async () => {
    await push(client, items);
    const after = await compare(client, items);
    expect(after).toMatchObject({ fields: [], id: null, settings: [] });
    const schema = await client.call("GET /v1/schema");
    expect(schema.id_field).toBe("sku");
    expect(schema.fields.map((f) => f.name).sort()).toEqual(["kind", "name", "path", "price"]);
    expect((await client.call("GET /v1/synonyms")).groups).toEqual([["sofa", "couch"]]);
  });

  test("sync sends everything, then only what changed", async () => {
    expect(await send(rows(2_500))).toEqual({ records: 2_500, changed: 2_500, missing: 0, deleted: 0, repeated: 0, misfits: [], extra: ["note"] });
    expect(await total()).toBe(2_500);
    const again = rows(2_500);
    again[7]!.price = 999;
    expect(await send(again)).toMatchObject({ records: 2_500, changed: 1, missing: 0 });
  });

  test("a purchase finds the search it came from, and a guest becomes a customer", async () => {
    const events = createEvents(client);
    const guest = newId();
    const { query_id, hits } = await client.call("POST /v1/search", { query: "chair", anonymous_id: guest, group: "seats", size: 3 });
    const [first] = drawHits(items as never, hits, { queryId: query_id, group: "seats" }, 0);
    await events.send({ type: "click", ...first!.ref, guestId: guest });
    // Nothing about the search: the guest's own click on the record says it.
    expect(await events.send({ type: "purchase", id: first!.id, eventId: newId(), guestId: guest, price: 10 })).toMatchObject({ stored: 1, matched: 1, unknown: [] });
    const customer = `c-${guest}`;
    expect(await events.join(customer, guest)).toEqual({ joined: 2, error: null });
    expect(await events.join(customer, guest)).toEqual({ joined: 0, error: null });
    expect(await events.send({ type: "convert", id: first!.id, eventId: newId(), customId: customer })).toMatchObject({ matched: 1 });
    expect(await events.send({ type: "click", id: "nothing", customId: customer })).toMatchObject({ unknown: ["nothing"] });
  });

  test("a tree is found by any level of it", async () => {
    const under = async (path: string) => (await client.call("POST /v1/search", { filters: { path: [path] }, size: 1 })).total;
    expect(await under("Garden")).toBe(1_250);
    expect(await under("Garden > Seats")).toBe(1_250);
    expect(await under("Seats")).toBe(0);
  });

  test("what the source no longer has is counted, and removed when told to", async () => {
    expect(await send(rows(2_400))).toMatchObject({ records: 2_400, missing: 100, deleted: 0 });
    expect(await total()).toBe(2_500);
    const told: number[] = [];
    const no = (missing: number) => told.push(missing) === 0;
    expect(await send(rows(2_400), { delete: no })).toMatchObject({ missing: 100, deleted: 0 });
    expect(told).toEqual([100]);
    expect(await total()).toBe(2_500);
    expect(await send(rows(2_400), { delete: true })).toMatchObject({ missing: 100, deleted: 100 });
    expect(await total()).toBe(2_400);
  });

  test("a source that comes back nearly empty removes nothing", async () => {
    const few = send(rows(10), { delete: true });
    expect(few).rejects.toBeInstanceOf(TooManyMissing);
    await few.catch(() => {});
    expect(await total()).toBe(2_400);
    expect(await send([], { delete: true, force: false }).catch((error) => error)).toBeInstanceOf(TooManyMissing);
    expect(await total()).toBe(2_400);
  });

  test("a value of another type and an id twice are told", async () => {
    const list = rows(2_400) as { price: unknown; sku: string }[];
    list[3]!.price = { usd: 4 };
    list.push({ ...list[5]!, sku: "s5" });
    expect(await send(list)).toMatchObject({ records: 2_400, repeated: 1, misfits: [{ field: "price", count: 1 }] });
  });

  test("a connection that keeps dropping loses nothing and doubles nothing", async () => {
    let calls = 0;
    const dropping = createClient({
      key,
      url,
      retries: 5,
      longestWait: 50,
      fetch: (async (...to: Parameters<typeof fetch>) => {
        calls++;
        if (calls % 4 === 1) throw new TypeError("network is down");
        const reply = await fetch(...to);
        // Taken by the API, and the answer lost on the way back.
        if (calls % 4 === 2) throw new TypeError("connection reset");
        return reply;
      }) as typeof fetch,
    });
    const list = rows(2_400).map((row) => ({ ...row, name: row.name + " again" }));
    const report = await sync(dropping, defineSource(items, async function* () { for (let i = 0; i < list.length; i += 500) yield list.slice(i, i + 500); }));
    expect(report).toMatchObject({ records: 2_400, missing: 0, repeated: 0 });
    expect(calls).toBeGreaterThan(8);
    expect(await total()).toBe(2_400);
    expect((await records.get("s2399"))?.name).toBe("Chair 2399 again");
    expect(await send(list)).toMatchObject({ changed: 0 });
  });

  test("one record, saved, read and removed", async () => {
    expect(await records.save({ sku: "new", name: "Stool", kind: "Home" })).toEqual({ changed: 1 });
    expect(await records.get("new")).toEqual({ sku: "new", name: "Stool", kind: "Home", path: ["Home"] } as never);
    expect(await total()).toBe(2_401);
    expect(await records.remove("new")).toEqual({ removed: 1 });
    expect(await records.get("new")).toBeNull();
    expect(await total()).toBe(2_400);
    await records.save([{ sku: "a", name: "A", kind: "Home" }, { sku: "b", name: "B", kind: "Home" }], { publish: false });
    expect(await total()).toBe(2_400);
    expect(await records.publish()).toMatchObject({ sent: 2 });
    expect(await records.remove(["a", "b", "c"])).toEqual({ removed: 2 });
  });

  test("pull writes the schema of what is there", async () => {
    const text = await pull(client, "items");
    expect(text).toContain("export const items = defineSchema(");
    expect(text).toContain('name: { type: "text", search: true, optional: true }');
    expect(text).toContain('price: { type: "number", filter: true, sort: true, optional: true }');
    expect(text).toContain('id: "sku"');
    expect(text).toContain('synonyms: [["sofa","couch"]]');
  });

  test("what is wrong for good is said at once, and what may pass is tried again", async () => {
    let calls = 0;
    const count = ((...to: Parameters<typeof fetch>) => (calls++, fetch(...to))) as typeof fetch;
    const wrong = await createClient({ key: "ns_live_nothing", url, fetch: count }).call("GET /v1/schema").catch((error: unknown) => error);
    expect(wrong).toBeInstanceOf(IntentSearchError);
    expect(wrong).toMatchObject({ status: 401, code: "invalid_key", temporary: false });
    expect((wrong as IntentSearchError).requestId).toStartWith("req_");
    expect(calls).toBe(1);
    const away = await createClient({ key, url: "http://localhost:1", longestWait: 10, retries: 1 }).call("GET /v1/schema").catch((error: unknown) => error);
    expect(away).toMatchObject({ status: 0, code: "network", temporary: true });
  });
});
