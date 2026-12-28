---
title: Commands and settings
lead: Look up the command line, the environment variables, the client and its errors.
---

## Commands

Run them with `npx intent-search`, `pnpm exec intent-search` or `bunx intent-search`, such as `npx intent-search push`. They read the service key from `.env.local` or `.env`. The ones about your account, from `login` to `logout` below, use this machine's login instead.

| Command | What it does |
|---|---|
| `login` | Logs this machine in to your account, in the browser. Then does what `link` does |
| `link [name]` | Asks which dataset the folder is for, or takes the one you name, and writes its two keys in `.env.local` |
| `datasets` | Lists your datasets, with the id of each |
| `datasets create <name>` | Makes a dataset |
| `datasets delete <name>` | Deletes a dataset with its records and keys, for good. Asks you to type its name |
| `usage` | Shows your plan, how many records and datasets you hold, and what you have used this month, each beside its limit |
| `logout` | Logs this machine out |
| `init` | Writes the files to start from. Leaves files that are there already |
| `push` | Makes the dataset what `search/schema.ts` says. Shows what changes, and asks |
| `sync` | Sends every record `search/source.ts` reads |
| `pull` | Writes the schema of a dataset that is there already |
| `check` | Compares the dataset with your files. Exits with 1 when they differ, for CI |

| Flag | On | What it does |
|---|---|---|
| `--dir <path>` | all | Where the files are, when not `search` or `src/search` |
| `--yes` | `push`, `init`, `link`, `sync --delete` | Does not ask. `link` then replaces keys that are there |
| `--no-open` | `login` | Prints the link and does not open the browser |
| `--confirm <name>` | `datasets delete` | The dataset's name, for a script that cannot type it. `--yes` is not enough |
| `--dry-run` | `push` | Says what would change, and changes nothing |
| `--delete` | `sync` | Also removes the records your source no longer has, and nothing else. Says how many, and asks |
| `--force` | `sync --delete` | Even when that is more than half of them |
| `--force` | `init`, `pull` | Writes over files that are there |

### How `login` works

It shows a code and waits, for 10 minutes at most. In the console you check that the code is the same, and log in. The machine then stays logged in until it was not used for 90 days.

A machine that is logged in can list, create and delete your datasets, and read the keys of each. It can also read your plan and how much of it is used. It cannot change your plan, your payments, your email address or your password.

- Continue only when you ran the command yourself. Whoever's terminal shows the code gets into your account.
- On a machine with no browser, open `https://app.intent-search.dev/connect` on another one and type the code.
- The login is kept in your home folder, in `.config/intent-search/login.json` (`%APPDATA%\intent-search` on Windows), and never in a project.
- To end it, run `npx intent-search logout`, or press Disconnect on the console's Account page. Changing your password ends all of them.
- Keys that were written in `.env.local` go on working after that. To stop those, revoke them on the dataset's API keys page.

### In a script

Nobody is there to answer, so a command that would ask stops, and says which flag to add. Your server needs no login: give it the two keys as environment variables.

```bash
npx intent-search datasets create shop-staging
npx intent-search link shop-staging --yes
```

## Environment variables

An app sets the two keys, and nothing else. `npx intent-search link` writes both in `.env.local`, and they are on the dataset's API keys page in the console.

| Name | What it is |
|---|---|
| `INTENT_SEARCH_SERVICE_KEY` | The service key. It can change your records, so only the server reads it |
| `NEXT_PUBLIC_INTENT_SEARCH_CLIENT_KEY` | The client key. The browser uses it for suggestions |

### If requests go through a proxy of your own

Skip this if you have no such proxy. Requests go to `https://api.intent-search.dev`.

Otherwise, set `NEXT_PUBLIC_INTENT_SEARCH_URL` to the proxy's address. Your pages, the browser and the commands all use it. If your server and the commands need a different address from the browser, give theirs in `INTENT_SEARCH_URL`. A client you make yourself with `createClient` reads neither: give it `url`.

## Time limits and retries

On a page, a search that gets no answer in 5 seconds is tried once more, and then the page is drawn with the state `unavailable`. The commands are more patient. Most apps leave this alone. To change it, add `api` in `search/server.ts`:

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
    // Give up after 2 seconds, and do not try again.
    api: { timeout: 2_000, retries: 0 },
  },
);
```

| In `api` | What it does |
|---|---|
| `timeout` | How long one try may take, in milliseconds. 5,000 on a page |
| `retries` | How many times to try again after an outage or a `429`, which means too many requests. 1 on a page |
| `longestWait` | The longest pause before trying again, in milliseconds. 1,000 on a page. A `429` can ask for a longer pause, and then there is no other try |
| `key`, `url` | The key and the address, in place of the environment variables |
| `fetch` | A `fetch` of your own, for a proxy or a test |
| `request` | Options for every `fetch` the SDK makes, such as `{ next: { revalidate: 60 } }` to have Next.js keep each answer for a minute |

## Errors

`search` and `similar` return an `error` with the state `unavailable` for what may pass. Everything else throws an `IntentSearchError`:

| | |
|---|---|
| `status` | The HTTP status. 0 when no reply came |
| `code` | A short name to check in your code, such as `invalid_key` or `rate_limited`. [Every code](https://intent-search.dev/docs/errors) |
| `message` | A sentence to read. It may be reworded |
| `temporary` | Nothing is wrong with the request, and it may work later: an outage, a `429`, or a `402` when your plan is used up |
| `retryAfter` | Seconds to wait, when the API said so |
| `requestId` | Names this request. Send it to us when you ask for help |

## Any endpoint

Most apps do not need this. For what the SDK has no function for, `client()` calls the whole [API](https://intent-search.dev/docs), typed by its method and path. Add it to what `search/server.ts` exports:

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

Then, on your server:

<!-- check
import { createServerSearch } from "@intent-search/nextjs/server";
import { products } from "../search/schema";
const { client } = createServerSearch(products);
export async function part() {
  $$
}
-->
```ts
const { documents } = await client().call("GET /v1/schema");

const { suggestions } = await client().call("GET /v1/suggest", {
  q: "jack",
  n: 5,
});

await client().call("DELETE /v1/users/:id", undefined, {
  path: { id: "customer-1042" },
});
```

`call` takes up to three things:

- The method and the path, as the API reference writes them.
- What to send: the body, or the query string of a `GET`. Write `undefined` when there is none.
- `path`, with a value for each part of the path that begins with a colon, such as `:id`.

## Without a framework

`@intent-search/core` has everything that is not a page: the schema, a client, `push`, `sync`, records and events. For a server in Express or Hono, a job, or a webhook:

```ts title="jobs/sync.ts"
import {
  createClient,
  createEvents,
  createRecords,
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

// The schema, then every record.
await push(client, products);
const report = await sync(client, source, { delete: true });
console.log(`${report.changed} new or changed`);
console.log(`${report.deleted} removed`);

// One record, when it changes.
const records = createRecords(products, () => client);
await records.save({ id: "2", name: "Tent", price: 210 });

// An order.
const events = createEvents(client);
await events.send({
  type: "purchase",
  id: "2",
  eventId: "order-1-1",
  customId: "customer-1042",
  price: 210,
});
```

## What changed

### After 0.3.1

- `sync` with `delete`, and `sync --delete`, remove only the records your source no longer has. They used to send every record again, and each one counted in your plan.
- `step`, which `sync` gives to `onProgress`, is `"removing"` where it was `"replacing"`.
- `replaceAll` is gone. To load everything again, call the [reindex endpoints](https://intent-search.dev/docs/api/reindex-start) with `client.call`.
- A `where` inside `ask` is added to the page's own `where`. It used to replace it.
- `npx intent-search usage` is new.
