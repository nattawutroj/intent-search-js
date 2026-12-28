---
title: Events and people
lead: Learn how to report what people open and buy, say who they are, and tell them about it.
---

## Why report anything

An event says that somebody did something with a result: opened it, put it in the cart, bought it. Search works without events. With them:

- The console shows which searches lead to a sale.
- Each person's results lean towards what they open and buy.

There are four types, and you cannot add others:

| Type | When to send it | From |
|---|---|---|
| `click` | Somebody opened a result | Your page |
| `add_to_cart` | Somebody put it in the cart | Your page |
| `purchase` | An order was confirmed | Your server |
| `convert` | Any other success of yours, such as a booking | Your server |

## Clicks and carts, from your pages

Your page tells your own server, and your server tells us. The route that does it is one file, and `init` has written it:

```ts title="app/api/intent-search/route.ts"
import { events } from "../../../search/server";

export const POST = events.handler();
```

For clicks, use `HitLink` in place of `next/link`. It reports them by itself.

For a button, call `sendEvent`. It needs to know which result the button belongs to, and `hit.ref` holds that. Make the button a component that takes it:

```tsx title="app/search/cart-button.tsx"
"use client";

import type { HitRef } from "@intent-search/nextjs";
import { sendEvent } from "@intent-search/nextjs/client";

interface Props {
  hit: HitRef;
  price: number;
}

export function CartButton({ hit, price }: Props) {
  function addToCart() {
    // Add it to your own cart here.
    sendEvent({
      type: "add_to_cart",
      ...hit,
      price,
      quantity: 1,
      currency: "USD",
    });
  }

  return <button onClick={addToCart}>Add to cart</button>;
}
```

Then draw both for each result:

<!-- check
import type { search } from "../../search/server";
import { HitLink } from "@intent-search/nextjs/link";
import { CartButton } from "./cart-button";
export default function Part({ hit }: { hit: Awaited<ReturnType<typeof search>>["hits"][number] }) { return (<>$$</>); }
-->
```tsx title="app/search/page.tsx"
<HitLink hit={hit} href={`/product/${hit.id}`}>
  {hit.document.name}
</HitLink>
<CartButton hit={hit.ref} price={hit.document.price} />
```

`sendEvent` never makes the page wait and never throws. If your server does not answer, it tries once more. The same event is never counted twice.

### If you move the route

Skip this if the route is at `app/api/intent-search/route.ts`, where `init` put it. Your pages send events to `/api/intent-search`, so there is nothing to set.

If you moved the file, put `EventsProvider` in your root layout and give it the new address. For a route at `app/api/shop-events/route.ts`:

```tsx title="app/layout.tsx"
import type { ReactNode } from "react";
import { EventsProvider } from "@intent-search/nextjs/client";

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <EventsProvider path="/api/shop-events">{children}</EventsProvider>
      </body>
    </html>
  );
}
```

`HitLink` and `sendEvent` on every page then use that address.

You need it too if `next.config.ts` sets a `basePath`, because the address then begins with it. With `basePath: "/shop"`, the path is `/shop/api/intent-search`.

### Purchases from a page

Skip this if you send orders from your server, as in the next section. That is the better way: anybody can send a false purchase from a browser, so the route refuses them.

If a page is the only place that knows about an order, name every type the route should take. The list replaces the usual one:

<!-- check
import { events } from "../../../search/server";
$$
-->
```ts title="app/api/intent-search/route.ts"
export const POST = events.handler({
  accept: ["click", "add_to_cart", "convert", "purchase"],
});
```

## Orders and bookings, from your server

Send a purchase where your code confirms the order, one event for each line of it:

<!-- check
import { events } from "../search/server";
declare const order: { id: string; lines: { id: string; productId: string; price: number; quantity: number }[] };
export async function part() {
  $$
}
-->
```ts
const { error, unknown } = await events.send(
  order.lines.map((line) => ({
    type: "purchase",
    id: line.productId,
    eventId: `${order.id}-${line.id}`,
    price: line.price,
    quantity: line.quantity,
    currency: "USD",
  })),
);

if (error) console.error("Not every event arrived:", error.message);
if (unknown.length > 0) console.warn("Not in the dataset:", unknown);
```

- `id` is the record's id, the same one your `search/source.ts` sends.
- `eventId` is made from your order, so sending an order twice counts it once.
- `error` is `null` when all went well. If we cannot be reached, `events.send` does not throw, so your order goes on. Send the same events again later.
- `unknown` lists ids that no record has. Usually another id of the product was sent, such as its SKU.

You do not have to say which search led to the order. We look for one from the 7 days before, in which the same person opened that record or put it in the cart. If you kept the search's `queryId` yourself, add it to the event.

### Bookings and other successes

Send a `convert`. Everything above is true of it too:

```ts title="app/actions.ts"
"use server";

import { events } from "../search/server";

export async function book(form: FormData): Promise<void> {
  // Make the booking in your own system first. Then:
  await events.send({ type: "convert", id: String(form.get("id")) });
}
```

### From a webhook or a job

When the customer's own browser called your code, as with a server action, the SDK knows who they are. When something else called it, such as a payment company's webhook, it cannot know, so you say who it was.

Save the guest's id with the order, where the customer places it:

<!-- check
import { events } from "../search/server";
declare function saveOrder(order: { customerId: string | null; guestId: string | null }): Promise<void>;
declare const customerId: string | null;
export async function part() {
  $$
}
-->
```ts
// null when nobody has sent an event as a guest
const guestId = await events.guestId();
await saveOrder({ customerId, guestId });
```

Then name them in the webhook. `customId` is your own id for a customer who was signed in, and `guestId` is for one who was not:

<!-- check
import { events } from "../search/server";
declare const order: { id: string; customerId: string | null; guestId: string | null };
declare const line: { id: string; productId: string; price: number };
export async function part() {
  $$
}
-->
```ts
await events.send({
  type: "purchase",
  id: line.productId,
  eventId: `${order.id}-${line.id}`,
  price: line.price,
  customId: order.customerId ?? undefined,
  guestId: order.guestId ?? undefined,
});
```

## Who somebody is

Skip this if nobody signs in to your site. Everybody is then a guest: a random id, kept in a cookie from the first event they send.

If people do sign in, add `customId` in `search/server.ts`. It is a function you write. It returns your own id for the person who is signed in, and nothing for everybody else. `getSession` stands for whatever your app reads the session with:

<!-- check
declare function getSession(): Promise<{ userId: string } | null>;
-->
```ts title="search/server.ts"
import { createServerSearch } from "@intent-search/nextjs/server";
import { filters } from "./filters";
import { products } from "./schema";
import type source from "./source";

export const { search, similar, records, events } = createServerSearch(
  products.rowsFrom<typeof source>(),
  {
    filters,
    // This line is new.
    customId: async () => (await getSession())?.userId,
  },
);
```

The SDK calls it on every search and every event. Your server reads the id from your own session, so nobody can act for somebody else. Use an id, **never a name or an email address**.

## When a guest signs in

A guest and a customer are two people until you say they are one. Say it in the code that signs people in, after the sign-in has worked:

<!-- check
import { events } from "../search/server";
declare const user: { id: string };
export async function part() {
  $$
  return { joined, error };
}
-->
```ts
const { joined, error } = await events.join(user.id);
```

- What they did as a guest is now theirs, and the guest's cookie is removed.
- `joined` is how many events moved. It is 0 when there was no guest.
- If we cannot be reached, `join` does not throw, so signing in goes on. `error` says what happened, nothing has moved, and you can call it again later.

> **It cannot be undone.** On a shared computer the guest may have been another person. Ask first there, or do not call it.

## Parts of your site

Use this if your site sells very different things. What somebody likes in shoes says nothing about office chairs.

Give each part a name of your own, and send it with the search. Preferences are then read from that part alone:

<!-- check
import { search } from "../search/server";
export async function part(searchParams: { [name: string]: string }) {
  $$
}
-->
```ts
await search(searchParams, { group: "shoes" });
```

To search in one part and still use what they did everywhere:

<!-- check
import { search } from "../search/server";
export async function part(searchParams: { [name: string]: string }) {
  $$
}
-->
```ts
await search(searchParams, {
  group: "shoes",
  preferencesFrom: "all",
});
```

Clicks from `HitLink` and events sent with `hit.ref` carry the name with them. A name is 1 to 64 letters, digits, hyphens, underscores, dots, colons or slashes, with no spaces. Never use a person's name or id.

## Cookies and consent

`@intent-search/nextjs` sets one cookie on your site, for guests. In an app with no server, [the page sets it](./react.md#the-guests-cookie), and earlier.

| | |
|---|---|
| Name | `intent_search_guest` |
| Holds | A random id. Nothing about the person |
| Set | With a guest's first event: a result they open, a button that reports, or `events.send` in a server action or a route they called. Not on a visit |
| Lasts | 90 days after the last of those |
| Used for | Ordering that guest's results, and counting what a search led to |

It is your site and your visitor, so telling them, and asking first where the law says so, is yours to do. Put the table above in your privacy policy.

### Keep guests another way

Skip this if the cookie suits you. To change it, add `guest` in `search/server.ts`:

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
    guest: "memory",
  },
);
```

| `guest` | What happens |
|---|---|
| `"cookie"` | The cookie above. This is what you get if you leave `guest` out |
| `"memory"` | Nothing is kept on the device. A guest is somebody new each time the page is loaded |
| `false` | Events are counted, and are about nobody |

### Ask before you set it

Give `guest` a function called `keep`, which says whether this visitor has agreed. This one reads a cookie named `consent`, which your own cookie banner would set:

<!-- check
import { createServerSearch } from "@intent-search/nextjs/server";
import { filters } from "./filters";
import { products } from "./schema";
import type source from "./source";
$$
-->
```ts title="search/server.ts"
import { cookies } from "next/headers";

async function keep() {
  const consent = (await cookies()).get("consent");
  return consent?.value === "yes" ? "cookie" : "memory";
}

export const { search, similar, records, events } = createServerSearch(
  products.rowsFrom<typeof source>(),
  {
    filters,
    guest: { keep },
  },
);
```

It is asked on every search and event. Once it stops answering `"cookie"`, the cookie is removed at the next event.

`guest` takes three more settings, and most sites need none of them:

| Setting | What it is for |
|---|---|
| `days` | How long the cookie lasts after the last event. 90 if you leave it out |
| `name` | Another name for the cookie |
| `domain` | One guest on all your subdomains. `domain: "example.com"` covers `www.example.com` and `shop.example.com` |

## When somebody asks about their data

Events are deleted after 90 days. To read or delete one person's sooner, use the console's Events page, or do it in code.

In code, add `client` to what `search/server.ts` exports:

<!-- check
import { createServerSearch } from "@intent-search/nextjs/server";
import { filters } from "./filters";
import { products } from "./schema";
import type source from "./source";
$$
-->
```ts title="search/server.ts"
export const { search, similar, records, events, client } =
  createServerSearch(products.rowsFrom<typeof source>(), { filters });
```

`client()` calls any endpoint of the API. The id is the one `customId` returns:

<!-- check
import { createServerSearch } from "@intent-search/nextjs/server";
import { products } from "../search/schema";
const { client } = createServerSearch(products);
export async function part() {
  $$
  return kept;
}
-->
```ts
const person = { path: { id: "customer-1042" } };

// Read what is kept.
const kept = await client().call("GET /v1/users/:id", undefined, person);

// Delete it.
await client().call("DELETE /v1/users/:id", undefined, person);
```

The second argument is what you send, and these two send nothing. [Any endpoint](./reference.md#any-endpoint) has more on `client()`.
