# intent-search for JavaScript

Search by meaning, not just keywords, in your own app: a schema, your records, and a page of results, typed from one end to the other.

| Package | What it is for |
|---|---|
| `@intent-search/nextjs` | Next.js: search on the server, controls in the browser, and the `intent-search` command |
| `@intent-search/react` | React without a server: a provider and hooks |
| `@intent-search/core` | The schema, the filters and a typed client, for anything else |
| `intent-search` | The command by itself, for a folder that has none of them yet |

The manual is in [`docs/`](./docs/nextjs.md), and the service is at [intent-search.dev](https://intent-search.dev). `examples/shop` is a shop that uses all of it.

## Working on it

```bash
bun install
bun run build       # packages/*/dist
bun run typecheck   # the packages, and test/types.ts: what has to be an error
bun run test
bun run e2e         # the examples in a real Chrome; build them first
scripts/fresh.sh <folder> <env file> npm pnpm bun   # packed, installed and built in a new app
scripts/release.sh --dry-run   # what would be published; without the flag, it is
```

The tests of the data side need a dataset made for them: `INTENT_SEARCH_TEST_KEY=… bun test packages/core/test/live.test.ts` replaces everything in it.

`docs/` is the only copy to edit. The build puts it in the packages, so that whoever installs one, or their coding agent, reads the version they have. `bun run typecheck` compiles every block of code in it. A block that is part of a file has a comment above it that says what is around it.

`packages/core/src/api.ts` is a copy of the API's published types (`https://intent-search.dev/docs/types.ts`). Do not edit it here.
