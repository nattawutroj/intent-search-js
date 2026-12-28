---
title: Schema and records
lead: Learn how to describe a record, send every record you have, and keep them up to date.
---

## Fields

Name the fields people search, filter or sort by. A record may hold more than that: every column you send is stored, and comes back with each result.

```ts title="search/schema.ts"
import { defineSchema } from "@intent-search/nextjs";

export const products = defineSchema(
  {
    name: { type: "text", search: { weight: 3 } },
    description: { type: "text", search: true, optional: true },
    sku_code: { type: "text", search: true, meaning: false },
    brand: { type: "text", search: true, filter: true },
    sizes: { type: "text", list: true, filter: true },
    price: { type: "number", filter: true, sort: true },
    rating: {
      type: "number",
      filter: true,
      sort: true,
      optional: true,
    },
    in_stock: { type: "boolean", filter: true },
    created: { type: "date", filter: "month", sort: true },
    department: { type: "text" },
    kind: { type: "text" },
    category: { type: "tree", from: ["department", "kind"] },
  },
  {
    id: "id",
    meaning: true,
    synonyms: [
      ["sneakers", "trainers"],
      ["rain jacket", "raincoat"],
    ],
    origins: ["http://localhost:*", "https://shop.example.com"],
  },
);
```

What a field can say about itself:

| Option | On | What it does |
|---|---|---|
| `search` | text | People find a record by the words in it. `{ weight: 3 }` counts three times as much, and a weight below 1 counts for less |
| `meaning: false` | searched text | Leaves the field out of search by meaning. Use it for codes and part numbers |
| `filter` | all but tree | People can narrow by it, and you can use it in `where`. A date says what to count by: `"day"`, `"week"`, `"month"`, `"quarter"` or `"year"` |
| `sort` | number, date, boolean | Results can be put in order by it |
| `list: true` | text | The field holds several texts, such as sizes |
| `optional: true` | all but tree | A record may leave it out, or hold `null` |
| `from` | tree | Makes categories inside categories from text fields you already have, the widest first. You do not send the tree itself |

The second argument holds the settings of the whole dataset:

| Setting | What it is | If you leave it out |
|---|---|---|
| `id` | The field that holds each record's id | It is `"id"` |
| `meaning` | `true` turns search by meaning on, `false` turns it off | Stays as it is in the dataset |
| `synonyms` | Groups of words that mean the same | Stay as they are |
| `origins` | The websites whose pages may use the client key | Stay as they are |

> **Lists are replaced whole.** If the dataset has three origins and you write one, the other two are removed. The same goes for `synonyms`.

## Push the schema

`push` makes the dataset match your file:

```bash
# Shows what changes, and asks
npx intent-search push

# Shows, and changes nothing
npx intent-search push --dry-run

# Does not ask, for CI
npx intent-search push --yes
```

Some changes index every record again, and `push` says so before it asks. Each record then counts as published in your plan, changed or not. Searches go on meanwhile, with the schema from before.

### A dataset that has fields already

Skip this if you started with `init` and an empty dataset. If somebody made the fields in the console, have them written into `search/schema.ts` for you:

```bash
npx intent-search pull --force
```

`--force` replaces the `search/schema.ts` you have. Without it, the command prints the code and leaves the file alone.

`pull` writes `optional: true` on every field, because the dataset does not know which ones are always there. Remove it from the fields every record has:

<!-- check
import { defineSchema } from "@intent-search/nextjs";
export const s = defineSchema({ $$ });
-->
```ts title="search/schema.ts"
// Every product has a name, so there is no "optional" here.
name: { type: "text", search: true },
description: { type: "text", search: true, optional: true },
```

## Send every record

If your table is small, return all of it, as in the quick start. If it is too large to hold in memory, give the rows a part at a time.

`db.products.page` below is not in this package. It stands for your own query: the next 1,000 rows after an id, in order of id.

<!-- check
declare const db: { products: { page(options: { after: string; limit: number }): Promise<{ id: string; name: string; sku_code: string; brand: string; sizes: string[]; price: number; in_stock: boolean; created: Date; department: string; kind: string; image: string }[]> } };
-->
```ts title="search/source.ts"
import { defineSource } from "@intent-search/nextjs";
import { products } from "./schema";

export default defineSource(products, async function* () {
  // The last id that was read.
  let after = "";

  while (true) {
    const rows = await db.products.page({ after, limit: 1000 });
    if (rows.length === 0) return;

    // Hands these rows over, then goes on.
    yield rows;
    after = rows.at(-1)!.id;
  }
});
```

Then send them:

```bash
# Sends everything, and says how many records your source no longer has
npx intent-search sync

# Also removes those from the dataset. Says how many, and asks
npx intent-search sync --delete
```

- Run it as often as you like, with `--delete` or without. A record that has not changed is not indexed again and not counted, also when others are removed.
- If it stops half way, run it again.
- `--delete` refuses to remove more than half of the dataset, in case your source read too little. If that is what you want, add `--force`.
- Run it on a schedule, such as every night, to catch anything that was missed. Nobody is there to answer then, so `sync --delete` needs `--yes`.

> **Visitors can read every column you send.** Leave out what they must not see, such as what an item costs you. After a sync you are told which columns the schema does not name, so look there.

`source.ts` can import your app's own database code, with `@/` paths and `server-only`.

## Change records as they change

Between two syncs, tell search about each change where your app already makes it, such as in a server action. `records` comes from `search/server.ts`:

<!-- check
declare const db: { products: { save(form: FormData): Promise<Parameters<typeof records.save>[0]>; remove(id: string): Promise<void> } };
-->
```ts title="app/actions.ts"
"use server";

import { records } from "../search/server";

export async function saveProduct(form: FormData): Promise<void> {
  const product = await db.products.save(form);
  // Adds it, or replaces the record with the same id.
  await records.save(product);
}

export async function removeProduct(id: string): Promise<void> {
  await db.products.remove(id);
  await records.remove(id);
}
```

Searches find the change by words as soon as the call returns. A search by meaning finds it once we have read the new text, which takes seconds for a few records. A record is always sent whole: there is no way to send one field of it.

For many at once, give `save` a list:

<!-- check
import type { RecordOf } from "@intent-search/nextjs";
import type { products } from "../search/schema";
import { records } from "../search/server";
declare const changed: RecordOf<typeof products>[];
export async function part() {
  $$
}
-->
```ts
await records.save(changed);
```

In a loop, each `save` would publish on its own, which is slow. Publishing is what makes a change show up in searches. Turn it off inside the loop, and do it once at the end:

<!-- check
import { records } from "../search/server";
declare const changed: Parameters<typeof records.save>[0][];
export async function part() {
  $$
}
-->
```ts
for (const product of changed) {
  await records.save(product, { publish: false });
}
await records.publish();
```

To read one back:

<!-- check
import { records } from "../search/server";
export async function part() {
  $$
  return stored;
}
-->
```ts
// null when there is none
const stored = await records.get("sku-1042");
```

## Types

To name a record's type in your own code:

<!-- check
import { products } from "../search/schema";
-->
```ts
import type { DocumentOf, RecordOf } from "@intent-search/nextjs";

// What you send
type NewProduct = RecordOf<typeof products>;

// What comes back
type Product = DocumentOf<typeof products>;
```

Your source may send columns the schema does not name, such as `image`. `products.rowsFrom<typeof source>()`, in `search/server.ts`, adds them to the type of every result. They are optional there, because a record sent before the column existed has none.
