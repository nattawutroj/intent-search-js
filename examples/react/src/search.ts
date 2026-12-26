import {
  createSearchHooks,
  defineFilters,
  defineSchema,
} from "@intent-search/react";

/** The same records as examples/shop, which has the source that sends them. */
const products = defineSchema({
  name: { type: "text", search: { weight: 3 } },
  brand: { type: "text", search: true, filter: true },
  price: { type: "number", filter: true, sort: true },
  in_stock: { type: "boolean", filter: true },
});

const filters = defineFilters(products, (f) => ({
  brand: f.anyOf("brand"),
  price: f.range("price"),
  inStock: f.toggle("in_stock"),
}));

export const {
  SearchProvider,
  useSearch,
  useSearchBox,
  useFilter,
  useSuggest,
  useSimilar,
  useEvents,
} = createSearchHooks(products, {
  api: {
    key: import.meta.env.VITE_INTENT_SEARCH_CLIENT_KEY,
    url: import.meta.env.VITE_INTENT_SEARCH_URL,
  },
  filters,
  size: 12,
});
