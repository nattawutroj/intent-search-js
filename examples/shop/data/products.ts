/** The shop's own database, which here is made up: the same 240 products every time. */
export interface ProductRow {
  id: string;
  name: string;
  description: string;
  brand: string;
  color: string;
  sizes: string[];
  price: number;
  rating: number | null;
  discount: number;
  in_stock: boolean;
  department: string;
  group: string;
  kind: string;
  created: Date;
  /** Not in the search schema, and still on every hit. */
  supplier: string;
}

const KINDS = [
  [
    "Women",
    "Shoes",
    "Trail running shoes",
    "Grip and cushioning for wet, rocky paths",
  ],
  ["Women", "Shoes", "Sandals", "Light and open, for hot days and beaches"],
  [
    "Women",
    "Clothing",
    "Rain jacket",
    "Keeps you dry in a downpour and packs into its own pocket",
  ],
  ["Women", "Clothing", "Fleece", "Soft and warm for cold evenings at camp"],
  [
    "Men",
    "Shoes",
    "Hiking boots",
    "High ankles and a stiff sole for long days with a heavy pack",
  ],
  [
    "Men",
    "Shoes",
    "Trail running shoes",
    "Grip and cushioning for wet, rocky paths",
  ],
  [
    "Men",
    "Clothing",
    "Rain jacket",
    "Keeps you dry in a downpour and packs into its own pocket",
  ],
  [
    "Men",
    "Clothing",
    "Merino base layer",
    "Worn next to the skin, warm when wet and slow to smell",
  ],
  [
    "Gear",
    "Camping",
    "Two-person tent",
    "Stands up to wind and sets up in five minutes",
  ],
  ["Gear", "Camping", "Sleeping bag", "Down filling for nights below freezing"],
  ["Gear", "Packs", "Daypack", "Room for lunch, water and a spare layer"],
  [
    "Gear",
    "Lighting",
    "Headlamp",
    "Two hundred lumens, and a red light that keeps your night vision",
  ],
] as const;
const BRANDS = ["Northpeak", "Merra", "Fjell & Co", "Red Wing Trail", "Altus"];
const COLORS = ["black", "blue", "green", "red", "sand"];
const SIZES = ["S", "M", "L", "XL"];

export async function allProducts(): Promise<ProductRow[]> {
  return Array.from({ length: 240 }, (_, i) => {
    const [department, group, kind, description] = KINDS[i % KINDS.length]!;
    const brand = BRANDS[(i * 7) % BRANDS.length]!;
    const color = COLORS[(i * 3 + Math.floor(i / 5)) % COLORS.length]!;
    return {
      id: `p${i + 1}`,
      name: `${brand} ${kind.toLowerCase()} ${i + 1}`,
      description,
      brand,
      color,
      sizes:
        department === "Gear" ? [] : SIZES.filter((_, s) => (i + s) % 3 !== 0),
      price: 12 + ((i * 37) % 280) + 0.5 * (i % 2),
      rating:
        i % 9 === 0 ? null : Number((2.5 + ((i * 7) % 26) / 10).toFixed(1)),
      discount: i % 4 === 0 ? 10 + (i % 5) * 10 : 0,
      in_stock: i % 6 !== 0,
      department,
      group,
      kind,
      created: new Date(Date.UTC(2026, i % 12, 1 + (i % 27))),
      supplier: `S-${100 + (i % 12)}`,
    };
  });
}
