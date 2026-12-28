# intent-search

The `intent-search` command by itself, so that this works in a folder that has nothing installed yet:

```bash
npx intent-search login  # opens your browser, where you say yes
npx intent-search link  # choose a dataset; its two keys go in .env.local
npx intent-search datasets  # list them; also create and delete
npx intent-search usage  # your plan, and how much of it is used
```

It works in a project in any language, and needs Node.js 20.12 or later. A new account has one empty dataset already. In a folder with a `package.json`, `login` does what `link` does by itself.

There is nothing to import here. For a JavaScript or TypeScript app, install the package that is made for it, which has the same command in it:

| Package | What it is for |
|---|---|
| [`@intent-search/nextjs`](https://www.npmjs.com/package/@intent-search/nextjs) | Next.js: search on the server, controls in the browser |
| [`@intent-search/react`](https://www.npmjs.com/package/@intent-search/react) | React without a server: a provider and hooks |
| [`@intent-search/core`](https://www.npmjs.com/package/@intent-search/core) | The schema, the filters and a typed client, for anything else |

Start at the [quick start](https://intent-search.dev/docs/start). You need an account, which `login` lets you make on the way.
