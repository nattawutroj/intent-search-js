import { defineSchema } from "@intent-search/nextjs";

export const products = defineSchema(
  {
    name: { type: "text", search: { weight: 3 } },
    description: { type: "text", search: true },
    brand: { type: "text", search: true, filter: true },
    color: { type: "text", search: true, filter: true },
    sizes: { type: "text", list: true, filter: true },
    price: { type: "number", filter: true, sort: true },
    rating: { type: "number", filter: true, sort: true, optional: true },
    discount: { type: "number", filter: true },
    in_stock: { type: "boolean", filter: true },
    created: { type: "date", filter: "quarter", sort: true },
    department: { type: "text" },
    group: { type: "text" },
    kind: { type: "text" },
    category: { type: "tree", from: ["department", "group", "kind"] },
  },
  {
    meaning: true,
    synonyms: [["rain jacket", "raincoat", "waterproof"]],
    origins: ["http://localhost:*"],
  },
);
