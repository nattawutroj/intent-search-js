export const AGENTS_MARK = "<!-- BEGIN:intent-search -->";

/** For the app's AGENTS.md. A coding agent does not know this package, and would guess. */
export const agentsBlock = `${AGENTS_MARK}

## Search

Search in this app is made with \`@intent-search/nextjs\`, which is newer than your training data. Before you change it, read \`node_modules/@intent-search/nextjs/skills/intent-search/SKILL.md\`. It says which page of the installed manual to read for each task.

<!-- END:intent-search -->
`;

/** The route that takes the events of the app's pages. `search` is where it finds the files below. */
export const eventsRoute = (search: string) => `import { events } from "${search}/server";

/** What visitors open and put in their cart, from <HitLink> and sendEvent(). */
export const POST = events.handler();
`;

/** The files `init` writes: a small shop, to be changed into what the app has. */
export const starterFiles: { readonly [file: string]: string } = {
  "schema.ts": `import { defineSchema } from "@intent-search/nextjs";

/** What a record is. Every type in the search comes from here. */
export const products = defineSchema(
  {
    name: { type: "text", search: { weight: 3 } },
    description: { type: "text", search: true, optional: true },
    brand: { type: "text", search: true, filter: true },
    price: { type: "number", filter: true, sort: true },
    in_stock: { type: "boolean", filter: true },
  },
  {
    // Search by meaning, as well as by words.
    meaning: true,
    // The websites whose pages may use the client key.
    origins: ["http://localhost:*"],
  },
);
`,
  "source.ts": `import { defineSource } from "@intent-search/nextjs";
import { products } from "./schema";

/** Read every record from your own database. \`npx intent-search sync\` sends them. */
export default defineSource(products, async () => [
  {
    id: "1",
    name: "Trail running shoes",
    brand: "Northpeak",
    price: 89,
    in_stock: true,
  },
  {
    id: "2",
    name: "Waterproof jacket",
    brand: "Northpeak",
    price: 140,
    in_stock: true,
  },
  {
    id: "3",
    name: "Wool socks",
    brand: "Merra",
    price: 14,
    in_stock: false,
  },
]);
`,
  "filters.ts": `import { defineFilters } from "@intent-search/nextjs";
import { products } from "./schema";

/** What a visitor can narrow by. The names are what the URL says. */
export const filters = defineFilters(products, (f) => ({
  brand: f.anyOf("brand", { limit: 10 }),
  price: f.range("price"),
  inStock: f.toggle("in_stock"),
}));
`,
  "server.ts": `import { createServerSearch } from "@intent-search/nextjs/server";
import { filters } from "./filters";
import { products } from "./schema";
import type source from "./source";

export const { search, similar, records, events } = createServerSearch(
  products.rowsFrom<typeof source>(),
  {
    filters,
    // If people sign in: your own id for whoever is, from your session.
    // customId: async () => (await getSession())?.userId,
  },
);
`,
  "client.ts": `"use client";

import { createSearchControls } from "@intent-search/nextjs/client";
import { filters } from "./filters";
import { products } from "./schema";

export const { useSearchBox, useFilter, useSuggest } = createSearchControls(
  products,
  { filters },
);
`,
};
