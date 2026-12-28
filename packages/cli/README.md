# intent-search

The `intent-search` command by itself, so that this works in a folder that has nothing installed yet:

```bash
npx intent-search login  # then choose a dataset or make one; its keys go in .env.local
npx intent-search datasets  # list them; also create and delete
```

There is nothing to import here. For an app, install the package that is made for it, which has the same command in it:

| Package | What it is for |
|---|---|
| [`@intent-search/nextjs`](https://www.npmjs.com/package/@intent-search/nextjs) | Next.js: search on the server, controls in the browser |
| [`@intent-search/react`](https://www.npmjs.com/package/@intent-search/react) | React without a server: a provider and hooks |
| [`@intent-search/core`](https://www.npmjs.com/package/@intent-search/core) | The schema, the filters and a typed client, for anything else |

Start at the [quick start](https://intent-search.dev/docs/start). You need an account, which `login` lets you make on the way.
