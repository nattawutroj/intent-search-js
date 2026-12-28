---
title: The results page
lead: Learn what search() takes and returns, and how to add suggestions, similar records and more pages.
---

## Search

`search` reads the query, the filters, the order and the page from the URL. It runs on your server. The second argument is for what the page itself decides:

<!-- check
import { search } from "../search/server";
export default async function Part({ searchParams }: { searchParams: Promise<{ [name: string]: string | string[] | undefined }> }) {
  $$
  return shop.total;
}
-->
```ts
const shop = await search(searchParams, {
  size: 24,
  where: { in_stock: true, price: { lte: 500 } },
  sort: "-created",
  highlight: ["name"],
});
```

Every option can be left out:

| Option | What it does |
|---|---|
| `size` | How many results on a page, 1 to 200. 20 if you leave it out |
| `where` | Keeps the page to some of your records. No link on the page takes it off, and the counts follow it. Empty, it narrows nothing |
| `sort` | The order when the URL asks for none. `price` is from the lowest, `-price` from the highest |
| `highlight` | Text fields to return with the matching words marked |
| `filters` | Other filters for this page. See [Filters](./filters.md#other-filters-on-one-page) |
| `group` | Your name for this part of your site. See [Events and people](./events.md#parts-of-your-site) |
| `personal: false` | The same results for everybody. The page can then be built once and cached |
| `path` | The page that the filter, order and page links open. Only for results drawn on another page: on a home page whose results are at `/search`, write `path: "/search"` |
| `mode` | How to match, below |
| `ask` | An option of [the API](https://intent-search.dev/docs/api/search) that has no name in this table. A `where` in it is added to the page's own, and takes nothing off it. Most pages need none |

> **Records of several companies.** Give each company a dataset of its own. `where` is a filter and not a wall: a search that forgets it finds everybody's records, and suggestions always read the whole dataset.

### How to match

Most pages leave `mode` out.

| `mode` | What it does |
|---|---|
| `"auto"` | Chooses for each query, and is what you get if you leave it out: words for a name or a code, meaning for a sentence about what somebody needs |
| `"keyword"` | Always by words |
| `"vector"` | Always by meaning |
| `"hybrid"` | Both at once |

A search by meaning puts the closest first, so `"vector"` and `"hybrid"` cannot be used with a `sort`.

### The same options on every page

Set them once, in `search/server.ts`. A page that gives the option itself uses its own:

<!-- check
import { createServerSearch } from "@intent-search/nextjs/server";
import { filters } from "./filters";
import { products } from "./schema";
import type source from "./source";
$$
-->
```ts title="search/server.ts"
export const { search, similar, records, events } = createServerSearch(
  products.rowsFrom<typeof source>(),
  {
    filters,
    size: 24,
  },
);
```

This works for `size`, `sort`, `mode`, `highlight`, `group`, `preferencesFrom` and `ask`.

### Conditions with "or" and "not"

A `where` is a list of things that must all be true. For anything else, make the condition with `or`, `and` and `not`. This one finds what is of two brands, or is sold out:

<!-- check
import { products } from "../search/schema";
import { search } from "../search/server";
declare const searchParams: { [name: string]: string };
-->
```ts
import { conditionsFor } from "@intent-search/nextjs";

const { or, not } = conditionsFor(products);

await search(searchParams, {
  where: or(
    { brand: ["Merra", "Altus"] },
    not({ in_stock: true }),
  ),
});
```

## States

`search` does not throw for something a visitor can meet. Draw each `state`:

| `state` | What happened |
|---|---|
| `ok` | Results for what was asked |
| `closest` | Nothing matched as typed. These are the nearest |
| `filtered_out` | There are results, and the filters leave none. Offer `clearHref` |
| `empty` | There are none |
| `unavailable` | An outage, a rate limit or a used-up quota. `error` says which |

A wrong key or a field the dataset does not have throws, so you see it while you build.

## What comes back

| Name | What it is |
|---|---|
| `hits` | The results. `hit.document` is your record, `hit.id` its id, `hit.position` where it stands |
| `total`, `totalIsExact` | How many. When `totalIsExact` is `false`, say "more than" |
| `filters` | Each filter with its values, counts and links |
| `activeFilters` | What is ticked, each with a `label` and an `href` that takes it off |
| `clearHref` | The same search with nothing ticked |
| `sort`, `sortHref("price")` | The order asked for, and a link to another. `sortHref(null)` is best match first |
| `page`, `pageCount`, `pages`, `prevHref`, `nextHref` | For a page bar |
| `moreHref` | The same page with more results under it. `null` at the end, and at 200 results |
| `queryId` | Names this search, for events |
| `degraded` | What was left out, such as search by meaning past the month's quota, or records that search by meaning cannot find yet |
| `reply` | The API's whole answer |

### Mark the matching words

Ask for `highlight: ["name"]`, and each result has the name in pieces, some of them a `match`. They are text and not HTML, so there is nothing to escape. A result found by its meaning has none, so show the name as it is:

```tsx title="app/search/name.tsx"
interface Piece {
  text: string;
  match: boolean;
}

interface Props {
  name: string;
  pieces: readonly Piece[] | undefined;
}

export function Name({ name, pieces }: Props) {
  if (!pieces) return name;
  return pieces.map((piece, i) =>
    piece.match ? <mark key={i}>{piece.text}</mark> : piece.text,
  );
}
```

<!-- check
import type { search } from "../../search/server";
import { Name } from "./name";
export default function Part({ hit }: { hit: Awaited<ReturnType<typeof search>>["hits"][number] }) { return (<>$$</>); }
-->
```tsx title="app/search/page.tsx"
<Name name={hit.document.name} pieces={hit.highlight.name?.[0]} />
```

## Order, pages and load more

Each of these is a link `search` has made for you. Draw a page bar or "Load more", whichever suits your page:

<!-- check
import Link from "next/link";
import { search } from "../search/server";
export default async function Part({ searchParams }: { searchParams: Promise<{ [name: string]: string | string[] | undefined }> }) {
  const shop = await search(searchParams);
  return (<>$$</>);
}
-->
```tsx
<Link href={shop.sortHref(null)} aria-current={shop.sort === null}>
  Best match
</Link>
<Link
  href={shop.sortHref("price")}
  aria-current={shop.sort === "price"}
>
  Lowest price
</Link>

<nav aria-label="Pages">
  {shop.pages.map((p) => (
    <Link key={p.page} href={p.href} aria-current={p.current}>
      {p.page}
    </Link>
  ))}
  {shop.nextHref && <Link href={shop.nextHref}>Next</Link>}
</nav>

{shop.moreHref && (
  <Link href={shop.moreHref} scroll={false}>
    Load more
  </Link>
)}
```

Pages reach 10,000 results in a search by words and 1,000 in a search by meaning. `pageCount` stops there.

## Suggestions while typing

Suggestions are words and phrases that finish what somebody types. They come from the text of your records unless you ask for other sources. They are not results: to show some of those too, ask for `records`.

`useSuggest` asks from the browser, with the client key. So your site's address has to be in `origins`, in `search/schema.ts`.

```tsx title="app/search/suggestions.tsx"
"use client";

import { useSearchBox, useSuggest } from "../../search/client";

export function SearchBoxWithSuggestions() {
  const box = useSearchBox();
  const { suggestions } = useSuggest({ query: box.value, size: 6 });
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
        autoComplete="off"
        onChange={(event) => box.setValue(event.target.value)}
      />
      {box.hidden.map(({ name, value }) => (
        <input key={name + value} type="hidden" name={name} value={value} />
      ))}
      <ul>
        {suggestions.map(({ text }) => (
          <li key={text}>
            <button type="button" onClick={() => box.submit(text)}>
              {text}
            </button>
          </li>
        ))}
      </ul>
    </form>
  );
}
```

| Option | What it does |
|---|---|
| `size` | How many suggestions. 8 if you leave it out |
| `from` | Where they come from, in the order you want, below |
| `records` | How many matching results to bring as well, up to 20. None if you leave it out. With it, each request counts as a search in your plan |
| `debounce` | How long to wait after the last key, in milliseconds. 200 if you leave it out |
| `minLength` | The fewest characters to ask for |

| Source in `from` | What it suggests |
|---|---|
| `"titles"` | Text from your records. This is what you get if you leave `from` out |
| `"queries"` | What other people searched for and found, on at least 3 different days. A new site has none yet, so use it together with `"titles"` |
| `"dictionary"` | Words from a Thai dictionary, whether or not a record has them |

This one offers titles first, then past searches, and three results under them:

<!-- check
import { useSearchBox, useSuggest } from "../search/client";
export function usePart() {
  const box = useSearchBox();
  $$
  return { suggestions, records };
}
-->
```ts
const { suggestions, records } = useSuggest({
  query: box.value,
  from: ["titles", "queries"],
  records: 3,
});
```

## A search box in your header

Give the box the address of your results page, as `path`. On that page it searches while somebody types. On every other page it waits for Enter, and then opens the results.

```tsx title="app/header-search.tsx"
"use client";

import { useSearchBox } from "../search/client";

export function HeaderSearch() {
  const box = useSearchBox({ path: "/search" });
  return (
    <form
      role="search"
      action={box.action}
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
        onChange={(event) => box.setValue(event.target.value)}
      />
      {box.hidden.map(({ name, value }) => (
        <input key={name + value} type="hidden" name={name} value={value} />
      ))}
      <button>Search</button>
    </form>
  );
}
```

To show it on every page, put it in your layout. Next.js builds some pages before anybody visits them, and on those the box appears only once JavaScript has loaded. `fallback` is a plain form that people see until then:

<!-- check
export default function Part() { return (<>$$</>); }
-->
```tsx title="app/layout.tsx"
import { Suspense } from "react";
import { HeaderSearch } from "./header-search";

// Inside <body>, above {children}:
<Suspense
  fallback={
    <form role="search" action="/search">
      <input type="search" name="q" aria-label="Search products" />
      <button>Search</button>
    </form>
  }
>
  <HeaderSearch />
</Suspense>
```

What `useSearchBox` takes. Every option can be left out:

| Option | What it does |
|---|---|
| `path` | The address of the results page, when the box is on other pages too |
| `live` | `true` searches while somebody types, `false` waits for Enter. If you leave it out, it is `true` on the results page and `false` everywhere else |
| `debounce` | How long to wait after the last key before searching, in milliseconds. 250 if you leave it out |
| `minLength` | The fewest characters to search for while typing. Enter searches for any |
| `history` | What typing does to the back button. `"replace"`, which you get if you leave it out, adds no steps. `"push"` adds one for each search while typing. Enter always adds one |

## Similar records

Give `similar` the id of the record on the page, and it finds others like it:

```tsx title="app/product/[id]/similar.tsx"
import { HitLink } from "@intent-search/nextjs/link";
import { similar } from "../../../search/server";

export async function SimilarProducts({ id }: { id: string }) {
  const { hits } = await similar({
    id,
    size: 4,
    where: { in_stock: true },
  });

  return hits.map((hit) => (
    <HitLink key={hit.id} hit={hit} href={`/product/${hit.id}`}>
      {hit.document.name}
    </HitLink>
  ));
}
```

Put it on your product page inside `<Suspense>`, so that the page does not wait for it. They are alike in meaning if `meaning` is on in your schema, and in words if it is not.

## A shelf on your home page

A shelf is a search with nothing typed: new arrivals, one brand, what is on sale. `personal: false` gives everybody the same results, so Next.js can build the page once and keep it. `cacheLife("minutes")` builds it again after a minute.

```tsx title="app/new/page.tsx"
import { cacheLife } from "next/cache";
import { search } from "../../search/server";

export default async function NewArrivals() {
  "use cache";
  cacheLife("minutes");

  const { hits } = await search({}, {
    sort: "-created",
    size: 12,
    personal: false,
  });

  return hits.map((hit) => <p key={hit.id}>{hit.document.name}</p>);
}
```

If your `next.config.ts` has no `cacheComponents: true`, leave out the import and the two lines at the top of the function, and write this above it instead:

```ts title="app/new/page.tsx"
export const revalidate = 60;
```
