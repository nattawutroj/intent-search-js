# @intent-search/react

Search by meaning, not just keywords, from a React app with no server of its own: a provider and hooks, typed from your own schema.

```bash
npm install @intent-search/react
```

```tsx
import { createSearchHooks, defineSchema } from "@intent-search/react";

const products = defineSchema({
  name: { type: "text", search: true },
  price: { type: "number", filter: true, sort: true },
});

export const { SearchProvider, useSearch, useSearchBox } =
  createSearchHooks(products, {
    api: { key: import.meta.env.VITE_INTENT_SEARCH_CLIENT_KEY },
  });
```

The key is a **client key**, which can search and nothing else. Never put a service key in a page.

With Next.js, use [`@intent-search/nextjs`](https://www.npmjs.com/package/@intent-search/nextjs): it searches on your server.

The manual is at [intent-search.dev](https://intent-search.dev/docs/sdk/react), and installed in `docs/`. React 18 or later. You need an account: [sign up](https://app.intent-search.dev/register).
