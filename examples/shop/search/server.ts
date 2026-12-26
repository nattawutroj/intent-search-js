import { createServerSearch } from "@intent-search/nextjs/server";
import { shopFilters } from "./filters";
import { products } from "./schema";
import { signedInAs } from "./session";
import type source from "./source";

export const { search, similar, records, events } = createServerSearch(
  products.rowsFrom<typeof source>(),
  {
    filters: shopFilters,
    size: 24,
    customId: signedInAs,
  },
);
