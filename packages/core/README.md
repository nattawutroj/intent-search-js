# @intent-search/core

What the intent-search packages are made of: the schema, the filters, a typed client for the API, and getting your records in. It has no dependencies and needs no framework, for a server in Express or Hono, a job, or a webhook.

```ts
import {
  createClient,
  defineSchema,
  defineSource,
  push,
  sync,
} from "@intent-search/core";

const products = defineSchema({
  name: { type: "text", search: true },
  price: { type: "number", filter: true, sort: true },
});
const source = defineSource(products, async () => [
  { id: "1", name: "Wool socks", price: 14 },
]);

const client = createClient({
  key: process.env.INTENT_SEARCH_SERVICE_KEY!,
});

await push(client, products);
await sync(client, source);

const { hits } = await client.call("POST /v1/search", {
  query: "warm feet",
});
```

For a page of results, use [`@intent-search/nextjs`](https://www.npmjs.com/package/@intent-search/nextjs) or [`@intent-search/react`](https://www.npmjs.com/package/@intent-search/react).

[Without a framework](https://intent-search.dev/docs/sdk/reference#without-a-framework) in the manual has more. You need an account: [sign up](https://app.intent-search.dev/register).
