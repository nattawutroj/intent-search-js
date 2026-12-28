import { describe, expect, test } from "bun:test";
import { defineFilters, defineSchema, type V1 } from "@intent-search/core";
import { asLinks, clearAll, drawPages, drawResults, pieces, readUrl, stateOf, toApiFields, toApiRecord, toSearchAsk, writeUrl, type FilterSet, type SearchParams } from "@intent-search/core/internal";
import { products, shop } from "./shop.js";

const set = shop as FilterSet;
const read = (query: string, filters: FilterSet = set) => readUrl(new URLSearchParams(query), filters);
const ask = (query: string, options: Parameters<typeof toSearchAsk<(typeof products)["fields"]>>[2] = {}) => toSearchAsk(read(query), set, options);

describe("the schema, as the API takes it", () => {
  test("a field with no use is not declared, and a tree is a filter on its paths", () => {
    const fields = toApiFields(products);
    expect(fields.map((f) => f.name)).toEqual(["name", "brand", "color", "size", "price", "rating", "discount", "in_stock", "released", "category"]);
    expect(fields.find((f) => f.name === "name")).toEqual({ name: "name", type: "text", search: { weight: 3 }, meaning: true, filter: false });
    expect(fields.find((f) => f.name === "released")).toEqual({ name: "released", type: "date", filter: { kind: "date", interval: "month" }, sort: true });
    expect(fields.find((f) => f.name === "category")).toEqual({ name: "category", type: "text", search: false, filter: true });
  });

  test("a record is sent with every path it is under, and its other columns", () => {
    expect(toApiRecord(products, { id: 1, department: "Women", group: "Shoes", supplier: "S" })).toEqual({ id: 1, department: "Women", group: "Shoes", supplier: "S", category: ["Women", "Women > Shoes"] });
    expect(toApiRecord(products, { department: "Women", group: null }).category).toEqual(["Women"]);
    expect(toApiRecord(products, { group: "Shoes" }).category).toEqual([]);
  });

  test("a mistake a type cannot see is refused where it is written", () => {
    expect(() => defineSchema({ ns_x: { type: "text" } })).toThrow("reserved");
    expect(() => defineSchema({ id: { type: "text" } })).toThrow("is the id of a record");
    expect(() => defineFilters(products, (f) => ({ x: f.bands("price", { odd: { from: 5, to: 5 } }) }))).toThrow("ends before it starts");
  });
});

describe("the URL", () => {
  test("says the search, and reads back the same", () => {
    const params: SearchParams = {
      query: "red & blue",
      filters: { brand: ["Nike", "Fjell & Co"], price: ["15-40"], category: ["Women > Shoes"], deal: ["true"] },
      sort: "-price",
      page: 3,
      rows: null,
    };
    const url = writeUrl(params, set);
    expect(url).toBe("?q=red+%26+blue&brand=Nike&brand=Fjell+%26+Co&price=15-40&category=Women+%3E+Shoes&deal=true&sort=-price&page=3");
    expect(read(url)).toEqual(params);
  });

  test("keeps what else the page has in it, and drops what no longer fits", () => {
    const params = read("view=grid&brand=Nike&rating=9+and+up&price=40-15&inStock=maybe&discount=lots&size=M&size=L&sort=brand&page=-2&rows=x&toString=1");
    expect(params).toEqual({ query: "", filters: { brand: ["Nike"], size: ["M"] }, sort: null, page: 1, rows: null });
    expect(writeUrl(params, set, new URLSearchParams("view=grid&brand=Old&utm=a&utm=b"))).toBe("?brand=Nike&size=M&view=grid&utm=a&utm=b");
  });

  test("cannot ask for more than a page would", () => {
    const params = read(`q=${"x".repeat(9_000)}&${Array.from({ length: 900 }, (_, i) => `brand=b${i}`).join("&")}&page=99999999&rows=99999999`);
    expect(params.query.length).toBe(500);
    expect(params.filters.brand!.length).toBe(100);
    expect(toSearchAsk(params, set, { size: 24 })).toMatchObject({ size: 192, from: 9_999 * 24 });
  });

  test("a range typed into two inputs is the same range", () => {
    expect(read("price.from=15&price.to=40").filters).toEqual({ price: ["15-40"] });
    expect(read("price.from=40&price.to=15").filters).toEqual({ price: ["15-40"] });
    expect(read("price.from=15&price.to=").filters).toEqual({ price: ["15-*"] });
    expect(read("price.from=&price.to=&q=x").filters).toEqual({});
    expect(read("price.from=cheap&price.to=9").filters).toEqual({ price: ["*-9"] });
    expect(writeUrl(read("price.from=15&price.to=40"), set, new URLSearchParams("price.from=15&price.to=40&utm=a"))).toBe("?price=15-40&utm=a");
  });

  test("a name from Object's own is no filter", () => {
    expect(readUrl({ constructor: "x", __proto__: "y" } as never, set).filters).toEqual({});
    expect(readUrl({}, set).filters).toEqual({});
  });
});

describe("the request", () => {
  test("ticks go in filters, conditions in where, and each filter asks for its own count", () => {
    expect(ask("q=boots&brand=Nike&rating=4+and+up&rating=low&price=*-40&inStock=true&category=Women&deal=true&discount=20&sort=-price&page=2", { where: { color: ["red", "blue"], released: { gte: new Date(0) } } })).toEqual({
      query: "boots",
      mode: "auto",
      filters: { brand: ["Nike"], rating: ["4-*", "*-3"], price: [{ lte: 40 }], in_stock: [true], category: ["Women"] },
      where: [
        { bool: { filter: [{ terms: { color: ["red", "blue"] } }, { range: { released: { gte: "1970-01-01T00:00:00.000Z" } } }] } },
        { bool: { should: [{ bool: { filter: [{ bool: { filter: [{ term: { brand: "Nike" } }, { term: { color: "black" } }] } }] } }, { bool: { filter: [{ bool: { filter: [{ term: { brand: "Aldo" } }, { term: { color: "red" } }] } }] } }], minimum_should_match: 1 } },
        { range: { discount: { gte: 20 } } },
      ],
      counts: {
        brand: { size: 10 },
        size: {},
        rating: { ranges: [{ from: 4 }, { from: 3 }, { to: 3 }] },
        price: { stats: true },
        in_stock: {},
        category: {},
        "when:deal": { where: expect.anything() },
      },
      sort: "-price",
      size: 20,
      from: 20,
    });
  });

  test("a page's own order is for when nobody asked for one, and an empty query is none", () => {
    expect(ask("q=++", { sort: "price" })).toMatchObject({ sort: "price" });
    expect(ask("q=++")).not.toHaveProperty("query");
    expect(ask("sort=-price", { sort: "price" })).toMatchObject({ sort: "-price" });
  });

  test("two filters on one field are both kept", () => {
    const both = defineFilters(products, (f) => ({ cheap: f.bands("price", { "under 20": { to: 20 } }), price: f.range("price") })) as FilterSet;
    const sent = toSearchAsk(read("cheap=under+20&price=5-*", both), both, {});
    expect(sent.filters).toEqual({ price: ["*-20"] });
    expect(sent.where).toEqual([{ range: { price: { gte: 5 } } }]);
    expect(sent.counts).toEqual({ price: { ranges: [{ to: 20 }], stats: true } });
  });

  test("what the SDK has no word for is sent as it is", () => {
    expect(ask("q=x", { ask: { explain: true, size: 3 } })).toMatchObject({ explain: true, size: 3 });
    // A page that is locked stays locked, whatever is asked beside it.
    const more = { term: { kind: "lamp" } };
    const locked = ask("q=x", { where: { brand: "Acme" } }).where as unknown[];
    expect(locked).toHaveLength(1);
    expect(ask("q=x", { where: { brand: "Acme" }, ask: { where: more } }).where).toEqual([...locked, more] as never);
    expect(() => ask("q=x", { size: 500 })).toThrow("1 to 200");
  });
});

const reply = (more: Partial<V1.SearchReply> = {}): V1.SearchReply => ({
  query_id: "q1",
  total: 45,
  total_is_exact: true,
  hits: [{ id: "7", score: 1, matched: "words", document: { id: "7", name: "Boot", brand: "Nike", category: ["Women"], supplier: "S-1" }, highlight: { name: ["\uE000Boot\uE001 one"] } }],
  filters: [],
  answered: { by: "words", reason: "looks_like_a_name", message: "" },
  counted_over: 60,
  aggregations: {
    brand: { buckets: [{ key: "Nike", count: 30 }, { key: "Aldo", count: 9 }], other: 6, missing: 0, other_values: 4 },
    rating: { buckets: [{ key: "4-*", count: 5 }, { key: "3-*", count: 12 }, { key: "*-3", count: 0 }], other: 0, missing: 0 },
    price: { buckets: [], other: 0, missing: 0, min: 8, max: 199 },
    in_stock: { buckets: [{ key: "false", count: 45 }], other: 0, missing: 0 },
    category: { buckets: [{ key: "Women > Shoes", count: 12 }, { key: "Women", count: 40 }, { key: "Men", count: 5 }], other: 0, missing: 0 },
    "when:deal": { count: 3 },
  },
  ...more,
});
function draw(query: string, got: V1.SearchReply | null) {
  const params = read(query);
  const url = (then: SearchParams) => writeUrl(then, set);
  const drawn = drawResults<any, typeof shop.filters, "links">(products, shop, params, 20, { reply: got, error: null }, asLinks(params, url));
  return { ...drawn, ...drawPages(params, 20, drawn.pageCount, url), clearHref: url(clearAll(params)) };
}

describe("what a page draws", () => {
  test("each kind of filter, with its counts and where each change leads", () => {
    const { filters } = draw("q=boot&brand=Nike&page=2", reply());
    expect(filters.brand.options).toEqual([
      { value: "Nike", count: 30, selected: true, href: "?q=boot" },
      { value: "Aldo", count: 9, selected: false, href: "?q=boot&brand=Nike&brand=Aldo" },
    ]);
    expect(filters.brand).toMatchObject({ values: ["Nike"], more: 4, clearHref: "?q=boot" });
    expect(filters.rating.options[0]).toEqual({ value: "4 and up", count: 5, selected: false, href: "?q=boot&brand=Nike&rating=4+and+up" });
    expect(filters.price).toMatchObject({ min: 8, max: 199, from: null, to: null });
    expect(filters.price.hrefFor(15, null)).toBe("?q=boot&brand=Nike&price=15-*");
    expect(filters.inStock).toEqual({ on: false, count: 0, href: "?q=boot&brand=Nike&inStock=true" });
    expect(filters.deal).toEqual({ on: false, count: 3, href: "?q=boot&brand=Nike&deal=true" });
    expect(filters.discount.hrefFor(20)).toBe("?q=boot&brand=Nike&discount=20");
    expect(filters.category.options.map((o) => [o.path, o.count, o.children.map((c) => [c.value, c.path, c.count])])).toEqual([
      ["Women", 40, [["Shoes", "Women > Shoes", 12]]],
      ["Men", 5, []],
    ]);
  });

  test("a form for a range keeps the rest of the search, and not its page", () => {
    const { form } = draw("q=boot&brand=Nike&brand=Aldo&price=1-9&page=2", reply()).filters.price;
    expect(form).toEqual({
      from: "price.from",
      to: "price.to",
      hidden: [
        { name: "q", value: "boot" },
        { name: "brand", value: "Nike" },
        { name: "brand", value: "Aldo" },
      ],
    });
  });

  test("values are shown in an order of your own, and the ones it leaves out after them", () => {
    const own = defineFilters(products, (f) => ({ brand: f.anyOf("brand", { sort: ["Aldo"] }) }));
    const params = readUrl(new URLSearchParams("brand=Zed"), own as FilterSet);
    const { filters } = drawResults<any, typeof own.filters, "links">(products, own, params, 20, { reply: reply(), error: null }, asLinks(params, (then) => writeUrl(then, own as FilterSet)));
    expect(filters.brand.options.map((o) => o.value)).toEqual(["Aldo", "Nike", "Zed"]);
  });

  test("one value of a choice and one path of a tree replace the one before", () => {
    const { filters } = draw("category=Men&size=M", reply());
    expect(filters.category.options[0]!.children[0]!.href).toBe("?size=M&category=Women+%3E+Shoes");
    expect(filters.size.hrefFor("L")).toBe("?size=L&category=Men");
    expect(filters.size.hrefFor(null)).toBe("?category=Men");
  });

  test("a value that is ticked and was not counted is there to take off", () => {
    const { filters } = draw("brand=Gone&category=Kids+%3E+Hats", reply());
    expect(filters.brand.options.at(-1)).toEqual({ value: "Gone", count: null, selected: true, href: "?category=Kids+%3E+Hats" });
    expect(filters.category.options.at(-1)).toMatchObject({ path: "Kids", count: null, children: [{ path: "Kids > Hats", selected: true }] });
  });

  test("a value that is ticked and is nowhere in the results has none, when every value was counted", () => {
    const got = reply();
    const brands = got.aggregations!["brand"] as V1.Buckets;
    const { filters } = draw("brand=Gone", { ...got, aggregations: { ...got.aggregations, brand: { ...brands, other_values: 0 } } });
    expect(filters.brand.options.at(-1)).toMatchObject({ value: "Gone", count: 0, selected: true });
  });

  test("what is ticked, each with its way out", () => {
    const { activeFilters, clearHref } = draw("q=x&brand=Nike&price=15-40&price=1-2&deal=true&discount=20", reply());
    expect(activeFilters.map((a) => [a.filter, a.label, a.href])).toEqual([
      ["brand", "Nike", "?q=x&price=15-40&deal=true&discount=20"],
      ["price", "15–40", "?q=x&brand=Nike&deal=true&discount=20"],
      ["deal", "deal", "?q=x&brand=Nike&price=15-40&discount=20"],
      ["discount", "discount: 20", "?q=x&brand=Nike&price=15-40&deal=true"],
    ]);
    expect(clearHref).toBe("?q=x");
  });

  test("a hit has its place, its search, its other columns and what matched", () => {
    const { hits } = draw("page=2", reply());
    expect(hits[0]).toMatchObject({ id: "7", position: 21, ref: { id: "7", queryId: "q1", position: 21, group: null }, extra: { supplier: "S-1" }, highlight: { name: [[{ text: "Boot", match: true }, { text: " one", match: false }]] } });
    expect(pieces("a \uE000b\uE001 c \uE000d\uE001")).toEqual([
      { text: "a ", match: false },
      { text: "b", match: true },
      { text: " c ", match: false },
      { text: "d", match: true },
    ]);
  });

  test("pages, and more under the same page", () => {
    expect(draw("page=2", reply({ total: 200 }))).toMatchObject({ pageCount: 10, prevHref: "?", nextHref: "?page=3", moreHref: "?page=2&rows=40" });
    expect(draw("page=2", reply({ total: 200 })).pages.map((p) => p.page)).toEqual([1, 2, 3, 4, 10]);
    expect(draw("page=2&rows=40", reply({ total: 200 }))).toMatchObject({ nextHref: "?page=4", moreHref: "?page=2&rows=60" });
    expect(draw("page=3", reply())).toMatchObject({ pageCount: 3, nextHref: null, moreHref: null });
    expect(draw("rows=200", reply({ total: 900 })).moreHref).toBeNull();
    // Meaning ranks a thousand and no more.
    expect(draw("", reply({ total: 5_000, answered: { by: "meaning", reason: "reads_like_a_need", message: "" } })).pageCount).toBe(50);
  });

  test("the state", () => {
    expect(stateOf(reply(), false)).toBe("ok");
    expect(stateOf(reply({ broadened: { required: "any" } }), false)).toBe("closest");
    expect(stateOf(reply({ answered: { by: "meaning", reason: "words_found_nothing", message: "" } }), false)).toBe("closest");
    expect(stateOf(reply({ total: 0, outside_filters: 4 }), true)).toBe("filtered_out");
    expect(stateOf(reply({ total: 0, counted_over: 0 }), true)).toBe("empty");
    expect(stateOf(reply({ total: 0, counted_over: 0 }), false)).toBe("empty");
    expect(draw("brand=Nike", null)).toMatchObject({ state: "unavailable", hits: [], total: 0, nextHref: null, activeFilters: [{ value: "Nike" }] });
  });
});
