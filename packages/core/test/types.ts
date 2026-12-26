/**
 * What has to compile and, under each `@ts-expect-error`, what has not to.
 * Checked by `bun run typecheck`; nothing here runs.
 */
import { conditionsFor, createRecords, defineFilters, defineSchema, defineSource, type Client, type DocumentOf, type RecordOf, type V1 } from "@intent-search/core";
import { createServerSearch } from "@intent-search/nextjs/server";
import { createSearchControls } from "@intent-search/nextjs/client";
import { products, shop } from "./shop.js";

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const is = <_T extends true>() => {};

const small = defineSchema(
  {
    title: { type: "text", search: true },
    brand: { type: "text", filter: true, optional: true },
    price: { type: "number", sort: true },
    made: { type: "date" },
    tags: { type: "text", list: true },
    path: { type: "tree", from: ["title", "brand"] },
  },
  { id: "sku" },
);
is<Equal<RecordOf<typeof small>, { sku: string | number; title: string; price: number; made: string | Date; tags: readonly string[]; brand?: string | null | undefined }>>();
is<Equal<DocumentOf<typeof small>, { sku: string | number; title: string; price: number; made: string; tags: readonly string[]; brand?: string | null }>>();

// -- schemas that make no sense
// @ts-expect-error a number is not searched by its words
defineSchema({ price: { type: "number", search: true } });
// @ts-expect-error a text cannot be sorted by
defineSchema({ name: { type: "text", sort: true } });
// @ts-expect-error a level that is no field
defineSchema({ a: { type: "text" }, t: { type: "tree", from: ["a", "b"] } });
// @ts-expect-error a level that is not text
defineSchema({ a: { type: "number" }, t: { type: "tree", from: ["a"] } });
// @ts-expect-error not a type there is
defineSchema({ a: { type: "keyword" } });

// -- a source, typed by the database
interface Row {
  sku: string;
  title: string;
  price: number;
  brand: string | null;
  made: Date;
  tags: string[];
  color: string;
  cost: number | null;
}
declare const findMany: () => Promise<Row[]>;
const source = defineSource(small, () => findMany());
async function* paged() {
  yield await findMany();
}
const paging = defineSource(small, paged);
// @ts-expect-error the database gives a price as text
defineSource(small, async () => [{ sku: "1", title: "x", price: "34", made: "", tags: [] }]);
// @ts-expect-error a required field is not there
defineSource(small, async () => [{ sku: "1", price: 3, made: "", tags: [] }]);

type Typed = DocumentOf<ReturnType<typeof small.rowsFrom<typeof source>>>;
is<Equal<Typed, { sku: string | number; title: string; price: number; made: string; tags: readonly string[]; brand?: string | null; color?: string; cost?: number | null }>>();
is<Equal<DocumentOf<ReturnType<typeof small.rowsFrom<typeof paging>>>, Typed>>();

// -- filters
// @ts-expect-error not a filter in the schema
defineFilters(products, (f) => ({ x: f.anyOf("name") }));
// @ts-expect-error a list of prices
defineFilters(products, (f) => ({ x: f.anyOf("price") }));
// @ts-expect-error a range of a text
defineFilters(products, (f) => ({ x: f.range("brand") }));
// @ts-expect-error not a tree
defineFilters(products, (f) => ({ x: f.tree("brand") }));
// @ts-expect-error a condition on a value of the wrong type
defineFilters(products, (f) => ({ x: f.when(f.and({ in_stock: "yes" })) }));
// @ts-expect-error a condition on a field that is no filter
defineFilters(products, (f) => ({ x: f.when({ name: "x" }) }));
defineFilters(products, (f) => ({
  // @ts-expect-error a number, as it was declared
  x: f.custom("number", (percent) => ({ range: { discount: { gte: percent.toUpperCase() } } })),
}));
const { and, not } = conditionsFor(products);
const outlet = defineFilters(products, (f) => ({ brand: f.anyOf("brand"), notNike: f.when(f.not({ brand: "Nike" })) }));

// -- a page drawn on the server
export async function page(params: Promise<{ [name: string]: string | string[] | undefined }>) {
  const { search, similar, records } = createServerSearch(products, { filters: shop });
  const { hits, filters, sortHref, clearHref, sort } = await search(params, { where: { brand: "Nike", price: { lte: 40 } }, sort: "-price", highlight: ["name"] });
  is<Equal<(typeof sort), "price" | "-price" | "released" | "-released" | null>>();
  is<Equal<(typeof filters.rating.options)[number]["value"], "4 and up" | "3 and up" | "low">>();
  is<Equal<typeof filters.discount.value, number | null>>();
  const name: string = hits[0]!.document.name;
  const href: string = filters.brand.options[0]!.href + filters.price.hrefFor(15, null) + filters.discount.hrefFor(20) + sortHref("price") + clearHref;
  const child: string = filters.category.options[0]!.children[0]!.href;
  const extra: unknown = hits[0]!.extra.supplier;
  // @ts-expect-error a field nobody declared
  hits[0]!.document.colour;
  // @ts-expect-error may be missing
  hits[0]!.document.rating.toFixed();
  // @ts-expect-error a server's page has links, not functions
  filters.brand.options[0]!.toggle();
  // @ts-expect-error not an order there is
  sortHref("brand");
  // @ts-expect-error a condition on a value of the wrong type
  await search(params, { where: { price: "40" } });
  // @ts-expect-error only what is searched can be marked
  await search(params, { highlight: ["price"] });
  await search(params, { where: and({ brand: "Nike" }, not({ color: "red" })) });
  const other = await search(params, { filters: outlet });
  other.filters.notNike.href;
  // @ts-expect-error the shop's filter, on the outlet's page
  other.filters.price;
  (await similar({ id: 4, size: 4, where: { in_stock: true } })).hits[0]!.document.price.toFixed();
  await records.save({ id: "1", name: "x", brand: "x", color: "x", price: 1, in_stock: true, department: "a", group: "b", supplier: "S-1" } as RecordOf<typeof products>);
  // @ts-expect-error a required field was left out
  await records.save({ id: "1" });
  return [name, href, child, extra];
}

// -- the same page's controls
export function Controls() {
  const { useFilter, useSearchBox, useSuggest } = createSearchControls(products, { filters: shop });
  const price = useFilter("price", { debounce: 200 });
  price.set(price.from, 40);
  useFilter("rating").toggle("low");
  useFilter("inStock").set(true);
  useSearchBox({ debounce: 0, history: "push" }).submit();
  const text: string | undefined = useSuggest({ query: "x", from: ["titles"] }).suggestions[0]?.text;
  // @ts-expect-error no such filter
  useFilter("colour");
  // @ts-expect-error a band nobody wrote
  useFilter("rating").toggle("5 and up");
  // @ts-expect-error a number
  useFilter("discount").set("20");
  return text;
}

declare const client: () => Client;
createRecords(small, client).get("1").then((record) => record?.title);

// -- records sent by the route itself, typed as an app has them
interface Shoe {
  readonly sku: string;
  title: string;
  sizes: readonly number[];
  maker?: { name: string; country: string | null };
}
declare const shoes: readonly Shoe[];
export async function byRoute() {
  const { changed } = await client().call("POST /v1/documents", { documents: shoes });
  is<Equal<typeof changed, number>>();
  await client().call("POST /v1/reindex/:id/documents", { documents: shoes }, { path: { id: "r" } });
  await client().call("POST /v1/documents", { documents: [{ id: 1, tags: ["a"] }, { id: 2, price: 3 }] });
  await client().call("POST /v1/documents", { documents: [] });
  // As one function that calls any route has it.
  const any = <R extends keyof V1.Routes>(route: R, ask: V1.Routes[R]["ask"]) => client().call(route, ask);
  await any("POST /v1/search", { query: "x" });
  // @ts-expect-error JSON has no word for a function
  await client().call("POST /v1/documents", { documents: [{ id: 1, price: () => 3 }] });
  // @ts-expect-error a date is sent as text
  await client().call("POST /v1/documents", { documents: [{ id: 1, made: new Date() }] });
  // @ts-expect-error nor for a `bigint`
  await client().call("POST /v1/documents", { documents: [{ id: 1, stock: 3n }] });
  // @ts-expect-error no records
  await client().call("POST /v1/documents", {});
  // @ts-expect-error not a key of a search
  await client().call("POST /v1/search", { qurey: "x" });
  // @ts-expect-error a search sends no records
  await client().call("POST /v1/search", { documents: shoes });
}
