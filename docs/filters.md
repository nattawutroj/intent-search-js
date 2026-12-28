---
title: Filters
lead: Learn how to declare what people can narrow by, draw it with counts, and nest one filter inside another.
---

## Declare them once

A filter is a way to narrow the results. You choose its name, such as `inStock`, and that name is what the URL says. The field it works on goes inside.

```ts title="search/filters.ts"
import { defineFilters } from "@intent-search/nextjs";
import { products } from "./schema";

export const filters = defineFilters(products, (f) => ({
  category: f.tree("category"),
  brand: f.anyOf("brand", { limit: 10 }),
  size: f.oneOf("sizes", { sort: ["S", "M", "L"] }),
  rating: f.bands("rating", {
    "4 and up": { from: 4 },
    "3 and up": { from: 3 },
  }),
  price: f.range("price"),
  inStock: f.toggle("in_stock"),
  deal: f.when(
    f.or(
      { brand: "Merra", price: { lte: 50 } },
      { brand: "Altus", price: { lte: 80 } },
    ),
  ),
}));
```

| Kind | For | In the URL |
|---|---|---|
| `anyOf(field, { limit, sort })` | A list to tick: any of the ticked values | `brand=Merra&brand=Altus` |
| `oneOf(field, { limit, sort })` | A list to choose one from | `size=M` |
| `bands(field, { … })` | Named ranges of a number. `from` is included, `to` is not | `rating=4 and up` |
| `range(field)` | Any range, both ends included: a slider, two inputs | `price=15-40`, `price=15-*`, `price=*-40` |
| `toggle(field)` | On keeps the records that are `true` | `inStock=true` |
| `tree(field, { multiple })` | Categories inside categories. One at a time, unless `multiple: true` | `category=Women > Shoes` |
| `when(condition)` | On keeps what a condition describes, over any fields. `lte` is "at most", and `gte` is "at least" | `deal=true` |
| `custom(type, clause)` | What no other kind can do, [below](#a-filter-of-your-own) | `minRating=4` |

Two settings for the lists:

| Setting | What it does |
|---|---|
| `limit` | How many values to show and count |
| `sort` | The order to show them in. `"count"` puts the most common first, and is what you get if you leave it out. `"value"` goes by the value. Or give a list in your own order, such as `["S", "M", "L"]` |

A range in the URL includes both of its ends, so `price=*-40` keeps what costs 40. The API's own `filters` are different: there `"*-40"` is under 40. That matters only if you send one yourself, with `ask` or `client.call`.

Only fields with `filter` in the schema can be used, and TypeScript refuses the rest. A value in the URL that a filter does not take is ignored, so an old link still opens.

## Draw them

Each filter comes back with its counts, and with links that change it. Everything that is a link is drawn on your server.

<!-- check
import Link from "next/link";
import { search } from "../search/server";
export default async function Part({ searchParams }: { searchParams: Promise<{ [name: string]: string | string[] | undefined }> }) {
  const { filters, activeFilters, clearHref } = await search(searchParams);
  return (<>$$</>);
}
-->
```tsx
<h3>Brand</h3>
{filters.brand.options.map((o) => (
  <Link
    key={o.value}
    href={o.href}
    scroll={false}
    aria-current={o.selected}
  >
    {o.value} <small>{o.count}</small>
  </Link>
))}

<Link
  href={filters.inStock.href}
  scroll={false}
  aria-current={filters.inStock.on}
>
  In stock <small>{filters.inStock.count}</small>
</Link>

<Link href={filters.price.hrefFor(null, 50)} scroll={false}>
  Up to $50
</Link>

{activeFilters.map((a) => (
  <Link key={a.filter + a.value} href={a.href} scroll={false}>
    {a.label} ×
  </Link>
))}
<Link href={clearHref}>Clear all</Link>
```

| Kind | What it has |
|---|---|
| `anyOf` | `options`, `values`, `more` (values left out by `limit`), `clearHref`, `hrefFor(values)` |
| `oneOf` | `options`, `value`, `more`, `clearHref`, `hrefFor(value)` |
| `bands` | `options`, `values`, `clearHref` |
| `range` | `min` and `max` of the records, `from` and `to` as asked, `form`, `clearHref`, `hrefFor(from, to)` |
| `toggle`, `when` | `on`, `count`, `href` |
| `tree` | `options`, each with `path` and `children`, `values`, `clearHref` |
| `custom` | `value`, `clearHref`, `hrefFor(value)` |

An option is `{ value, count, selected, href }`. A count is how many results ticking it would leave, with everything else that is ticked. `count` is `null`, and draws nothing, for a ticked value that `limit` left out.

In `activeFilters`, `label` is what to show: the value for a list, a band's name, or `15–40` for a range. For a `toggle` or a `when` it is the filter's own name, such as `inStock`. To show "In stock" there, look at `a.filter` and write your own words.

> **Why ticked values keep their neighbours.** A filter's counts follow the other filters and never its own, so somebody who ticked one brand can still add another.

## Filters inside filters

A tree is made from text fields your records already have, the widest first:

<!-- check
import { defineSchema } from "@intent-search/nextjs";
export const s = defineSchema({ $$ });
-->
```ts title="search/schema.ts"
department: { type: "text" },
kind: { type: "text" },
category: { type: "tree", from: ["department", "kind"] },
```

Draw it with a component that calls itself:

```tsx title="app/search/tree.tsx"
import type { TreeOption } from "@intent-search/nextjs";
import Link from "next/link";

interface Props {
  options: readonly TreeOption<"links">[];
}

export function Tree({ options }: Props) {
  return (
    <ul>
      {options.map((o) => (
        <li key={o.path}>
          <Link href={o.href} scroll={false} aria-current={o.selected}>
            {o.value} <small>{o.count}</small>
          </Link>
          {o.children.length > 0 && <Tree options={o.children} />}
        </li>
      ))}
    </ul>
  );
}
```

Draw it on your results page. Choosing `Women` finds what is under `Women > Shoes` as well.

<!-- check
import { search } from "../../search/server";
import { Tree } from "./tree";
export default async function Part({ searchParams }: { searchParams: Promise<{ [name: string]: string | string[] | undefined }> }) {
  const { filters } = await search(searchParams);
  return (<>$$</>);
}
-->
```tsx title="app/search/page.tsx"
<Tree options={filters.category.options} />
```

### One filter after another

To show a filter only once another is chosen, draw it only then. This one shows sizes when a category is ticked:

<!-- check
import Link from "next/link";
import { search } from "../../search/server";
export default async function Part({ searchParams }: { searchParams: Promise<{ [name: string]: string | string[] | undefined }> }) {
  const { filters } = await search(searchParams);
  return (<>$$</>);
}
-->
```tsx title="app/search/page.tsx"
{filters.category.values.length > 0 &&
  filters.size.options.map((o) => (
    <Link key={o.value} href={o.href} scroll={false}>
      {o.value} <small>{o.count}</small>
    </Link>
  ))}
```

## Two inputs for a range

A plain form does it, with no JavaScript. `form` has the names to give the two inputs. `form.hidden` is the rest of the search, so that setting a price does not lose the query:

<!-- check
import { search } from "../search/server";
export default async function Part({ searchParams }: { searchParams: Promise<{ [name: string]: string | string[] | undefined }> }) {
  const { filters } = await search(searchParams);
  $$
}
-->
```tsx
const { form, from, to } = filters.price;
return (
  <form>
    <input
      type="number"
      name={form.from}
      defaultValue={from ?? ""}
      aria-label="Lowest price"
    />
    <input
      type="number"
      name={form.to}
      defaultValue={to ?? ""}
      aria-label="Highest price"
    />
    {form.hidden.map(({ name, value }) => (
      <input key={name + value} type="hidden" name={name} value={value} />
    ))}
    <button>Set</button>
  </form>
);
```

Either input may be left empty.

## A slider

A filter that moves many times a second cannot be a link. `useFilter` shows the change at once and searches once it stops:

```tsx title="app/search/price-slider.tsx"
"use client";

import { useFilter } from "../../search/client";

interface Props {
  min: number;
  max: number;
}

export function PriceSlider({ min, max }: Props) {
  const price = useFilter("price", { debounce: 200 });
  const top = price.to ?? Math.ceil(max);
  return (
    <label aria-busy={price.pending}>
      Up to ${top}
      <input
        type="range"
        min={Math.floor(min)}
        max={Math.ceil(max)}
        value={top}
        onChange={(event) =>
          price.set(price.from, Number(event.target.value))
        }
      />
    </label>
  );
}
```

`filters.price` holds the lowest and the highest price there is. Both are `null` when no result has a price, so check before you draw it:

<!-- check
import { search } from "../../search/server";
export default async function Part({ searchParams }: { searchParams: Promise<{ [name: string]: string | string[] | undefined }> }) {
  const { filters } = await search(searchParams);
  const { min, max } = filters.price;
  return (<>$$</>);
}
-->
```tsx title="app/search/page.tsx"
import { Suspense } from "react";
import { PriceSlider } from "./price-slider";

// After: const { min, max } = filters.price;
{min !== null && max !== null && (
  <Suspense>
    <PriceSlider min={min} max={max} />
  </Suspense>
)}
```

## Other filters on one page

Declare a second set, and pass it to the search of that page. The types follow it.

```tsx title="app/brand/[name]/page.tsx"
import { Suspense } from "react";
import { defineFilters } from "@intent-search/nextjs";
import { products } from "../../../search/schema";
import { search } from "../../../search/server";

const brandFilters = defineFilters(products, (f) => ({
  size: f.anyOf("sizes"),
  price: f.range("price"),
}));

interface Props {
  params: Promise<{ name: string }>;
  searchParams: Promise<{ [name: string]: string | string[] | undefined }>;
}

export default function BrandPage(props: Props) {
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <Brand {...props} />
    </Suspense>
  );
}

async function Brand({ params, searchParams }: Props) {
  const brand = decodeURIComponent((await params).name);
  const { hits, filters } = await search(searchParams, {
    where: { brand },
    filters: brandFilters,
  });

  return (
    <p>
      {hits.length} from {brand}, in {filters.size.options.length} sizes
    </p>
  );
}
```

### With a search box or a slider on that page

Those run in the browser and need the same filters. Move `brandFilters` out of the page into a file of its own, and import it from there:

```ts title="search/brand-filters.ts"
import { defineFilters } from "@intent-search/nextjs";
import { products } from "./schema";

export const brandFilters = defineFilters(products, (f) => ({
  size: f.anyOf("sizes"),
  price: f.range("price"),
}));
```

Then make the hooks for that page:

```ts title="search/brand-client.ts"
"use client";

import { createSearchControls } from "@intent-search/nextjs/client";
import { brandFilters } from "./brand-filters";
import { products } from "./schema";

export const { useSearchBox, useFilter } = createSearchControls(
  products,
  { filters: brandFilters },
);
```

The brand page's own box and slider import their hooks from `search/brand-client`, not from `search/client`.

## A filter of your own

Most pages do not need this. `custom` is for a condition no other kind can make. It takes two things:

- The type of the value in the URL: `"text"`, `"number"` or `"boolean"`.
- A function that gets that value and returns a condition in the API's own format. The [API reference](https://intent-search.dev/docs/api/search) has every one it takes.

With this one, `/search?minRating=4` keeps the records rated 4 or more:

<!-- check
import { defineFilters } from "@intent-search/nextjs";
import { products } from "./schema";
export const own = defineFilters(products, (f) => ({ $$ }));
-->
```ts title="search/filters.ts"
minRating: f.custom("number", (least) => ({
  range: { rating: { gte: least } },
})),
```

A filter of your own has no counts. It comes back with `value`, `clearHref` and `hrefFor(value)`.
