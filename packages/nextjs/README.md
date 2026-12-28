# @intent-search/nextjs

Search by meaning, not just keywords, in your Next.js app. The search runs on your server, every type comes from your own schema, and filters are links, so the back button and a shared address work.

```bash
npm install @intent-search/nextjs
npx intent-search login  # then choose a dataset or make one; its keys go in .env.local
npx intent-search init
```

`init` writes a schema, a source for your records, and both sides of the search. Describe your records there, then:

```bash
npx intent-search push   # the dataset becomes what your schema says
npx intent-search sync   # your records
```

```tsx
import { search } from "../../search/server";

interface Props {
  searchParams: Promise<{ [name: string]: string | string[] | undefined }>;
}

export default async function SearchPage({ searchParams }: Props) {
  const { hits, total, filters } = await search(searchParams);
  return hits.map((hit) => <h2 key={hit.id}>{hit.document.name}</h2>);
}
```

Next.js 15 or later, with the App Router. You need an account: [sign up](https://app.intent-search.dev/register).

- [Quick start](https://intent-search.dev/docs/start)
- [Filters](https://intent-search.dev/docs/sdk/filters), with counts, trees and sliders
- [Events and people](https://intent-search.dev/docs/sdk/events), and the one cookie this sets

The same manual is installed in `docs/`. For a coding agent, start at `skills/intent-search/SKILL.md`.
