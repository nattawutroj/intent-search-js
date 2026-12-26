/**
 * The filters a page offers, declared once and typed from the schema.
 *
 * A filter is a way to narrow, not a field: `rating` can be three bands on one
 * page and a slider on another, and a deal is a condition over several fields.
 */
import type { V1 } from "./api.js";
import { clauseOf, conditions, type Condition, type Conditions, type Match, type Where } from "./conditions.js";
import type { Fields, Filterable, Schema, TreeNames } from "./schema.js";

export interface AnyOf {
  readonly kind: "anyOf";
  readonly field: string;
  readonly limit?: number | undefined;
  readonly sort?: ValueSort | undefined;
}
export interface OneOf {
  readonly kind: "oneOf";
  readonly field: string;
  readonly limit?: number | undefined;
  readonly sort?: ValueSort | undefined;
}
export interface Bands<Label extends string = string> {
  readonly kind: "bands";
  readonly field: string;
  readonly bands: { readonly [L in Label]: { readonly from?: number; readonly to?: number } };
}
export interface Range {
  readonly kind: "range";
  readonly field: string;
}
export interface Toggle {
  readonly kind: "toggle";
  readonly field: string;
}
export interface Tree {
  readonly kind: "tree";
  readonly field: string;
  readonly limit?: number | undefined;
  readonly multiple?: boolean | undefined;
}
export interface When {
  readonly kind: "when";
  readonly clause: V1.Clause;
}
export interface Custom<V> {
  readonly kind: "custom";
  readonly read: (text: string) => V | undefined;
  readonly write: (value: V) => string;
  readonly clause: (value: V) => V1.Clause;
}

export type Filter = AnyOf | OneOf | Bands | Range | Toggle | Tree | When | Custom<any>;
export type Filters = { readonly [name: string]: Filter };

/** A list of your own puts its values first, in its order, and the rest after them. */
export type ValueSort = "count" | "value" | readonly string[];

export interface ListOptions {
  /** How many values to count, the most common first. */
  limit?: number | undefined;
  /** The order to show them in: the most common first, by the value itself, or an order of your own: `["easy", "moderate", "hard"]`. */
  sort?: ValueSort | undefined;
}

/** What a custom filter's value is. It comes from the URL, so it is read as this or not taken. */
interface Values {
  text: string;
  number: number;
  boolean: boolean;
}

/** The kinds of filter there are, for one schema. */
export interface FilterKinds<S extends Fields> extends Conditions<S> {
  /** A list to tick, and any of the ticked values will do: brands, colours. */
  anyOf(field: Filterable<S, "text" | "date">, options?: ListOptions): AnyOf;
  /** A list to choose one value from: a size. */
  oneOf(field: Filterable<S, "text" | "date">, options?: ListOptions): OneOf;
  /** Named ranges of a number: `from` is included and `to` is not. */
  bands<const Label extends string>(
    field: Filterable<S, "number">,
    bands: { readonly [L in Label]: { readonly from?: number; readonly to?: number } },
  ): Bands<Label>;
  /** Any range of a number, both ends included: a price slider. */
  range(field: Filterable<S, "number">): Range;
  /** On keeps the records that are `true`: in stock. */
  toggle(field: Filterable<S, "boolean">): Toggle;
  /** Categories inside categories, from a `tree` field. One at a time unless `multiple`. */
  tree(field: TreeNames<S>, options?: { limit?: number | undefined; multiple?: boolean | undefined }): Tree;
  /** On keeps the records a condition describes: today's deals. */
  when(what: Match<S> | Condition<S>): When;
  /**
   * Anything else: your own clause of the query DSL, from one value in the URL.
   *
   * ```ts
   * discount: f.custom("number", (percent) => ({ range: { discount: { gte: percent } } }))
   * ```
   */
  custom<T extends keyof Values>(type: T, clause: (value: Values[T]) => V1.Clause): Custom<Values[T]>;
}

export interface FilterSet<F extends Filters = Filters> {
  readonly schema: Schema;
  readonly filters: F;
}

const READ: { [T in keyof Values]: (text: string) => Values[T] | undefined } = {
  text: (text) => text || undefined,
  number: (text) => (text.trim() !== "" && Number.isFinite(Number(text)) ? Number(text) : undefined),
  boolean: (text) => (text === "true" ? true : text === "false" ? false : undefined),
};

const kinds = {
  ...conditions,
  anyOf: (field: string, options: ListOptions = {}): AnyOf => ({ kind: "anyOf", field, ...options }),
  oneOf: (field: string, options: ListOptions = {}): OneOf => ({ kind: "oneOf", field, ...options }),
  bands: (field: string, bands: Bands["bands"]): Bands => {
    if (Object.keys(bands).length === 0) throw new Error(`the bands of "${field}" need at least one`);
    for (const [label, { from, to }] of Object.entries(bands)) {
      if (from === undefined && to === undefined) throw new Error(`the band "${label}" of "${field}" needs "from", "to" or both`);
      if (from !== undefined && to !== undefined && from >= to) throw new Error(`the band "${label}" of "${field}" ends before it starts`);
    }
    return { kind: "bands", field, bands };
  },
  range: (field: string): Range => ({ kind: "range", field }),
  toggle: (field: string): Toggle => ({ kind: "toggle", field }),
  tree: (field: string, options: { limit?: number; multiple?: boolean } = {}): Tree => ({ kind: "tree", field, ...options }),
  when: (what: Where<Fields>): When => ({ kind: "when", clause: clauseOf(what) }),
  custom: <T extends keyof Values>(type: T, clause: (value: Values[T]) => V1.Clause): Custom<Values[T]> => ({
    kind: "custom",
    read: READ[type],
    write: String,
    clause,
  }),
};

/**
 * Declare the filters a page offers. The names are yours: they are what the URL
 * says and what `filters` is keyed by.
 *
 * ```ts
 * export const shopFilters = defineFilters(products, (f) => ({
 *   brand:   f.anyOf("brand", { limit: 10 }),
 *   price:   f.range("price"),
 *   inStock: f.toggle("in_stock"),
 * }));
 * ```
 */
export function defineFilters<S extends Fields, Id extends string, Row, const F extends Filters>(
  schema: Schema<S, Id, Row>,
  declare: (f: FilterKinds<S>) => F,
): FilterSet<F> {
  return { schema: schema as unknown as Schema, filters: declare(kinds as unknown as FilterKinds<S>) };
}

/** No filters at all, for a page that offers none. */
export const noFilters = (schema: Schema): FilterSet<{}> => ({ schema, filters: {} });
