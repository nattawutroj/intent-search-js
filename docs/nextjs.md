---
title: Next.js quick start
lead: Learn how to describe your records, send them, and draw a page of results on your server.
---

You need a Next.js app, version 15 or later with the App Router. You also need an account, which step 2 lets you make on the way.

## 1. Install

```bash
npm install @intent-search/nextjs
npx intent-search init
```

`pnpm add` and `bun add` work too. `init` writes six files into your app. It never replaces a file you already have. In an app with a `src` folder, everything goes inside it.

| File `init` writes | What it holds | What you do |
|---|---|---|
| `search/schema.ts` | What a record is. Every type comes from here | Change it, in step 3 |
| `search/source.ts` | How to read your records from your database | Change it, in step 4 |
| `search/filters.ts` | What people can narrow by | Change it when your fields differ |
| `search/server.ts` | `search()`, for your pages | Keep it |
| `search/client.ts` | Hooks for the search box, for the browser | Keep it |
| `app/api/intent-search/route.ts` | Takes the clicks your pages report | Keep it |

You create two more yourself: the page of results in step 5, and the search box in step 6.

## 2. Connect a dataset

A dataset is where we keep a copy of your records, so that people can search them.

```bash
npx intent-search login
```

This prints a code and opens the console. Sign in or sign up there, check that the page shows the same code, and log in. A new account has one dataset already, which is empty, and the command takes that one. If you have more, choose one in the terminal or make another. The command writes its two keys in `.env.local`:

```bash title=".env.local"
INTENT_SEARCH_SERVICE_KEY=nsk_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
NEXT_PUBLIC_INTENT_SEARCH_CLIENT_KEY=nsk_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

- The **service key** can change your records, so it stays on your server.
- The **client key** can only search. The browser uses it for suggestions, so anybody can read it.

You log in once on each machine. In your next app, run `npx intent-search link`, which asks only for the dataset.

You can also copy both keys by hand, from the dataset's API keys page in the console. On the server you deploy to, set the same two names where it keeps its environment variables.

## 3. Describe your records

Open `search/schema.ts` and name the fields people search, filter or sort by:

```ts title="search/schema.ts"
import { defineSchema } from "@intent-search/nextjs";

export const products = defineSchema(
  {
    name: { type: "text", search: { weight: 3 } },
    description: { type: "text", search: true, optional: true },
    brand: { type: "text", search: true, filter: true },
    price: { type: "number", filter: true, sort: true },
    in_stock: { type: "boolean", filter: true },
  },
  {
    // Search by meaning, as well as by words.
    meaning: true,
    // The websites whose pages may use the client key.
    origins: ["http://localhost:*", "https://shop.example.com"],
  },
);
```

| You write | What it does |
|---|---|
| `search: true` | People can find a record by the words in this field |
| `search: { weight: 3 }` | The same, and a match here counts three times as much |
| `filter: true` | People can narrow the results by this field |
| `sort: true` | Results can be put in order by this field |
| `optional: true` | Some of your records do not have this field |
| `meaning: true` | People also find a record by what they mean: "something for the rain" finds "Waterproof jacket" |

Then make the dataset match the file:

```bash
npx intent-search push
```

> **Your id.** Every record needs an `id`, and the SDK knows that, so do not list it among the fields. If yours has another name, such as `sku`, add `id: "sku"` beside `meaning` and `origins`.

## 4. Send your records

Open `search/source.ts` and return your own records, read from your own database. TypeScript checks each one against the schema.

```ts title="search/source.ts"
import { defineSource } from "@intent-search/nextjs";
import { products } from "./schema";

export default defineSource(products, async () => [
  {
    id: "1",
    name: "Trail running shoes",
    brand: "Northpeak",
    price: 89,
    in_stock: true,
  },
  {
    id: "2",
    name: "Waterproof jacket",
    brand: "Northpeak",
    price: 140,
    in_stock: true,
  },
  {
    id: "3",
    name: "Wool socks",
    brand: "Merra",
    price: 14,
    in_stock: false,
  },
]);
```

```bash
npx intent-search sync
```

You should see `3 records read, 3 new or changed`. Run it again whenever your records change. The ones that have not changed are not counted again. [Schema and records](./data.md) has the rest.

## 5. Draw the results

These two files are in your app already. The first says what people can narrow by:

```ts title="search/filters.ts"
import { defineFilters } from "@intent-search/nextjs";
import { products } from "./schema";

export const filters = defineFilters(products, (f) => ({
  brand: f.anyOf("brand", { limit: 10 }),
  price: f.range("price"),
  inStock: f.toggle("in_stock"),
}));
```

The second makes `search()`. `rowsFrom<typeof source>()` is for TypeScript: it adds the columns your source sends that the schema does not name, such as an image, to the type of each result.

```ts title="search/server.ts"
import { createServerSearch } from "@intent-search/nextjs/server";
import { filters } from "./filters";
import { products } from "./schema";
import type source from "./source";

export const { search, similar, records, events } = createServerSearch(
  products.rowsFrom<typeof source>(),
  { filters },
);
```

Now create the page:

```tsx title="app/search/page.tsx"
import { Suspense } from "react";
import Link from "next/link";
import { search } from "../../search/server";

interface Props {
  searchParams: Promise<{ [name: string]: string | string[] | undefined }>;
}

export default function SearchPage({ searchParams }: Props) {
  return (
    <main>
      <Suspense fallback={<p>Searching…</p>}>
        <Results searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Results({ searchParams }: Props) {
  const results = await search(searchParams);
  const { state, query, hits, total, filters, clearHref } = results;

  return (
    <>
      <aside>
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
      </aside>

      {state === "ok" && <p>{total} products</p>}
      {state === "closest" && (
        <p>Nothing matches exactly. These are the closest.</p>
      )}
      {state === "empty" && <p>Nothing found for “{query}”.</p>}
      {state === "filtered_out" && (
        <p>
          Nothing with these filters.{" "}
          <Link href={clearHref}>Take them off</Link>
        </p>
      )}
      {state === "unavailable" && (
        <p>Search is not available right now. Try again in a minute.</p>
      )}

      {hits.map((hit) => (
        <article key={hit.id}>
          <h2>{hit.document.name}</h2>
          <p>${hit.document.price}</p>
        </article>
      ))}
    </>
  );
}
```

Open `/search?q=jacket`. You should see the jacket. The query, the filters, the order and the page are all in the URL, so links, the back button and a reload work.

`search()` is in a component of its own, inside `<Suspense>`, because a new Next.js app does not build without it. People see the `fallback` until the first results are there. While they type or filter, the results on the page stay until the next ones arrive.

### If the page must work without JavaScript

Skip this if it does not have to. With `<Suspense>`, the browser needs JavaScript to show the results. To send them in the page itself, call `search()` in `SearchPage` and leave `<Suspense>` out. Then look in `next.config.ts`. If it has `cacheComponents: true`, as a new app does, add this line to the page. If it does not, leave the line out, because the build stops at it:

```ts title="app/search/page.tsx"
export const instant = false;
```

## 6. Add a search box

`search/client.ts` is in your app already. It makes the hooks the browser uses:

```ts title="search/client.ts"
"use client";

import { createSearchControls } from "@intent-search/nextjs/client";
import { filters } from "./filters";
import { products } from "./schema";

export const { useSearchBox, useFilter, useSuggest } = createSearchControls(
  products,
  { filters },
);
```

Create the box:

```tsx title="app/search/search-box.tsx"
"use client";

import { useSearchBox } from "../../search/client";

export function SearchBox() {
  const box = useSearchBox();
  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        box.submit();
      }}
    >
      <input
        type="search"
        aria-label="Search products"
        name={box.name}
        value={box.value}
        aria-busy={box.pending}
        onChange={(event) => box.setValue(event.target.value)}
      />
      {/* What is ticked, for a browser with no JavaScript. */}
      {box.hidden.map(({ name, value }) => (
        <input key={name + value} type="hidden" name={name} value={value} />
      ))}
      <button>Search</button>
    </form>
  );
}
```

Then open `app/search/page.tsx` again. Import the box, and put it first inside `<main>`. Next.js needs `<Suspense>` around a component that reads the URL in the browser.

<!-- check
import { Suspense } from "react";
export default function Part() { return (<>$$</>); }
-->
```tsx title="app/search/page.tsx"
import { SearchBox } from "./search-box";

// First inside <main>:
<Suspense>
  <SearchBox />
</Suspense>
```

The results follow as somebody types, a moment after they stop. For a box on every page, see [A search box in your header](./search.md#a-search-box-in-your-header).

## 7. Report what people open

`HitLink` is a `next/link` that also tells your server which result was opened. In `app/search/page.tsx`, use it in place of the `<h2>`, with the address of your own product page:

<!-- check
import type { search } from "../../search/server";
export default function Part({ hit }: { hit: Awaited<ReturnType<typeof search>>["hits"][number] }) { return (<>$$</>); }
-->
```tsx title="app/search/page.tsx"
import { HitLink } from "@intent-search/nextjs/link";

// In place of <h2>{hit.document.name}</h2>:
<HitLink hit={hit} href={`/product/${hit.id}`}>
  <h2>{hit.document.name}</h2>
</HitLink>
```

The click goes to the route `init` wrote, so there is nothing to add:

```ts title="app/api/intent-search/route.ts"
import { events } from "../../../search/server";

export const POST = events.handler();
```

Open a result, then the console's Events page. You should see the click, and the search it came from. From then on, each person's results move towards what they open. [Events and people](./events.md) covers carts, orders, sign-in, and the cookie this sets.

## Before you deploy

Add the address of your site to `origins`. Without it, the browser cannot ask for suggestions there.

<!-- check
import { defineSchema } from "@intent-search/nextjs";
export const s = defineSchema({ name: { type: "text" } }, { $$ });
-->
```ts title="search/schema.ts"
origins: ["http://localhost:*", "https://www.your-site.com"],
```

Send the change to the dataset, then check that everything is ready:

```bash
npx intent-search push
npx intent-search check
```

`check` says what is wrong, such as a schema you did not push or a dataset with no records. It exits with 1 when something is, so it can run in CI.

Last, add the two keys from `.env.local` to your host's environment variables. Do it before you build, because the build writes the client key into the browser's code.
