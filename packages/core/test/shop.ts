import { defineFilters, defineSchema } from "@intent-search/core";

export const products = defineSchema({
  name: { type: "text", search: { weight: 3 } },
  brand: { type: "text", search: true, filter: true },
  color: { type: "text", filter: true },
  size: { type: "text", filter: true, optional: true, list: true },
  price: { type: "number", sort: true, filter: true },
  rating: { type: "number", filter: true, optional: true },
  discount: { type: "number", filter: true, optional: true },
  in_stock: { type: "boolean", filter: true },
  released: { type: "date", filter: "month", sort: true, optional: true },
  department: { type: "text" },
  group: { type: "text" },
  category: { type: "tree", from: ["department", "group"] },
});

export const shop = defineFilters(products, (f) => ({
  brand: f.anyOf("brand", { limit: 10 }),
  size: f.oneOf("size"),
  rating: f.bands("rating", { "4 and up": { from: 4 }, "3 and up": { from: 3 }, low: { to: 3 } }),
  price: f.range("price"),
  inStock: f.toggle("in_stock"),
  category: f.tree("category"),
  deal: f.when(f.or(f.and({ brand: "Nike", color: "black" }), f.and({ brand: "Aldo", color: "red" }))),
  discount: f.custom("number", (percent) => ({ range: { discount: { gte: percent } } })),
}));
