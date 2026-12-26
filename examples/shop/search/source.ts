import { defineSource } from "@intent-search/nextjs";
import { allProducts } from "@/data/products";
import { products } from "./schema";

export default defineSource(products, () => allProducts());
