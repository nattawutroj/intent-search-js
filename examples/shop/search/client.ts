"use client";

import { createSearchControls } from "@intent-search/nextjs/client";
import { shopFilters } from "./filters";
import { products } from "./schema";

export const { useSearchBox, useFilter, useSuggest } = createSearchControls(
  products,
  { filters: shopFilters },
);
