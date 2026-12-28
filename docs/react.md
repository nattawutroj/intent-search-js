---
title: React without a server
lead: Learn how to search from the browser alone, in a single-page app.
---

For an app with no server of its own, such as one built with Vite. With Next.js, use `@intent-search/nextjs`: it searches on your server, and the page arrives with its results in it.

## Set it up

```bash
npm install @intent-search/react
```

```ts title="src/search.ts"
import {
  createSearchHooks,
  defineFilters,
  defineSchema,
} from "@intent-search/react";

const products = defineSchema({
  name: { type: "text", search: { weight: 3 } },
  brand: { type: "text", search: true, filter: true },
  price: { type: "number", filter: true, sort: true },
  in_stock: { type: "boolean", filter: true },
});

const filters = defineFilters(products, (f) => ({
  brand: f.anyOf("brand"),
  price: f.range("price"),
  inStock: f.toggle("in_stock"),
}));

export const {
  SearchProvider,
  useSearch,
  useSearchBox,
  useFilter,
  useSuggest,
  useSimilar,
  useEvents,
} = createSearchHooks(products, {
  api: { key: import.meta.env.VITE_INTENT_SEARCH_CLIENT_KEY },
  filters,
});
```

Put the key in `.env.local`. Use the **client key**, from the dataset's API keys page. Anybody who opens your page can read it, so never put the service key here. They can also search the whole dataset with it, whatever `where` your app sends. If one customer's people must not see another's records, give each customer a dataset of its own.

```bash title=".env.local"
VITE_INTENT_SEARCH_CLIENT_KEY=nsk_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

On the same page of the console, add your site's address to the allowed origins. While you build, that is `http://localhost:*`.

Records are sent from a server or a script, never from a page. See [Without a framework](./reference.md#without-a-framework).

## Search

```tsx title="src/app.tsx"
import { SearchProvider, useSearch, useSearchBox } from "./search";

export function App() {
  return (
    <SearchProvider>
      <Box />
      <Results />
    </SearchProvider>
  );
}

function Box() {
  const box = useSearchBox();
  return (
    <input
      type="search"
      aria-label="Search products"
      value={box.value}
      onChange={(event) => box.setValue(event.target.value)}
    />
  );
}

function Results() {
  const { state, hits, filters, pending, hasMore, loadMore } =
    useSearch();

  if (state === "loading") return <p>Loading</p>;
  if (state === "unavailable") {
    return <p>Search is not available right now.</p>;
  }
  if (state === "empty") return <p>Nothing found.</p>;

  return (
    <div aria-busy={pending}>
      {filters.brand.options.map((o) => (
        <label key={o.value}>
          <input
            type="checkbox"
            checked={o.selected}
            onChange={o.toggle}
          />
          {o.value} <small>{o.count}</small>
        </label>
      ))}
      {hits.map((hit) => (
        <a key={hit.id} href={`/product/${hit.id}`} onClick={hit.click}>
          {hit.document.name}, ${hit.document.price}
        </a>
      ))}
      {hasMore && <button onClick={loadMore}>Load more</button>}
    </div>
  );
}
```

The search is in the URL, as with Next.js. Filters are the same as in [Filters](./filters.md), with functions in place of links:

| On a server | In the browser |
|---|---|
| `option.href` | `option.toggle()` |
| `filter.hrefFor(value)` | `filter.set(value)` |
| `filter.clearHref`, `clearHref` | `filter.clear()`, `clearFilters()` |
| `sortHref(order)` | `setSort(order)` |
| `nextHref`, `pages` | `setPage(page)`, `pageCount` |
| `moreHref` | `loadMore()`, while `hasMore` |

## The provider

`SearchProvider` goes around everything that uses the hooks. It works with nothing set. What it can take:

| Prop | What it does |
|---|---|
| `where` | Keeps every search under it to some of your records. Empty, it narrows nothing |
| `keep="memory"` | Leaves the URL alone. The search is lost when the page is loaded again |
| `group`, `preferencesFrom` | The part of your site this is. See [Parts of your site](./events.md#parts-of-your-site) |
| `location`, `navigate` | For an app with a router, below |
| `userToken`, `onUserTokenExpired` | For an app where people sign in, below |

### With a router

Skip this if your app has no router: the hooks read and change the URL themselves. If it has one, such as React Router, the router has to know. `location` is the query string it has now, and `navigate` is how to go to another:

<!-- check
import type { ReactNode } from "react";
import { SearchProvider } from "./search";
declare function useLocation(): { search: string };
declare function useNavigate(): (to: string, options: { replace: boolean }) => void;
declare const page: ReactNode;
export function Part() {
  $$
}
-->
```tsx title="src/app.tsx"
// useLocation and useNavigate are React Router's.
const { search } = useLocation();
const navigate = useNavigate();

return (
  <SearchProvider location={search} navigate={navigate}>
    {page}
  </SearchProvider>
);
```

## Clicks and carts

In the example above, `onClick={hit.click}` reports that a result was opened. For a button, use `useEvents`:

```tsx title="src/cart-button.tsx"
import type { HitRef } from "@intent-search/react";
import { useEvents } from "./search";

interface Props {
  hit: HitRef;
  price: number;
}

export function CartButton({ hit, price }: Props) {
  const events = useEvents();

  function addToCart() {
    // Add it to your own cart here.
    events.send({ type: "add_to_cart", ...hit, price });
  }

  return <button onClick={addToCart}>Add to cart</button>;
}
```

Draw it with `<CartButton hit={hit.ref} price={hit.document.price} />`.

## People who sign in

Skip this if nobody signs in to your app. Everybody is then a guest.

A page cannot say who somebody is by your own id, because anybody could send somebody else's. So a server of yours makes a token for the person who is signed in, and the page passes it on.

On your server, install `@intent-search/core`, and answer a route such as `/api/search-token` with this:

<!-- check
declare const user: { id: string };
export async function part() {
  $$
  return user_token;
}
-->
```ts
import { createClient } from "@intent-search/core";

const client = createClient({
  key: process.env.INTENT_SEARCH_SERVICE_KEY!,
});

// user is whoever your own session says is signed in.
const { user_token } = await client.call("POST /v1/user-tokens", {
  user_id: user.id,
});
```

In the page, fetch the token and give it to the provider. It lasts a day. When it has run out, `onUserTokenExpired` is called, and the same function fetches another:

```tsx title="src/signed-in.tsx"
import {
  type ReactNode,
  useCallback,
  useEffect,
  useState,
} from "react";
import { SearchProvider } from "./search";

export function SignedIn({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const reply = await fetch("/api/search-token");
    const { user_token } = await reply.json();
    setToken(user_token);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <SearchProvider userToken={token} onUserTokenExpired={refresh}>
      {children}
    </SearchProvider>
  );
}
```

## The guest's cookie

The SDK sets one cookie on your site, for guests:

| | |
|---|---|
| Name | `intent_search_guest` |
| Holds | A random id. Nothing about the person |
| Set | By the page, at a guest's first search |
| Lasts | 90 days after their last search or event. Some browsers drop a cookie set by a page after 7 days |
| Used for | Ordering that guest's results, and counting what a search led to |

It is your site and your visitor, so telling them, and asking first where the law says so, is yours to do. Put the table above in your privacy policy.

To keep guests another way, add `guest` beside `filters` in `src/search.ts`. `"memory"` keeps nothing on the device, and `false` counts events that are about nobody. To ask the visitor first, give it a function:

<!-- check
import { createSearchHooks, defineSchema } from "@intent-search/react";
const products = defineSchema({ name: { type: "text" } });
export const hooks = createSearchHooks(products, { api: { key: "" }, $$ });
-->
```ts title="src/search.ts"
guest: {
  // agreed() is yours: whether this visitor said yes.
  keep: () => (agreed() ? "cookie" : "memory"),
},
```
