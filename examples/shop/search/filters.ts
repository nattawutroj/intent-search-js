import { defineFilters } from "@intent-search/nextjs";
import { products } from "./schema";

/** One of each kind of filter there is. */
export const shopFilters = defineFilters(products, (f) => ({
  category: f.tree("category"),
  brand: f.anyOf("brand", { limit: 10 }),
  size: f.oneOf("sizes", { sort: ["XS", "S", "M", "L", "XL"] }),
  rating: f.bands("rating", {
    "4 and up": { from: 4 },
    "3 and up": { from: 3 },
  }),
  price: f.range("price"),
  inStock: f.toggle("in_stock"),
  deal: f.when(
    f.or(
      f.and({ brand: "Northpeak", color: "black" }),
      f.and({ brand: "Merra", color: ["red", "blue"] }),
    ),
  ),
  discount: f.custom("number", (percent) => ({
    range: { discount: { gte: percent } },
  })),
}));

/** A brand's page has no use for a list of brands. */
export const brandFilters = defineFilters(products, (f) => ({
  color: f.anyOf("color"),
  price: f.range("price"),
}));
