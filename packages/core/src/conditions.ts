/** Conditions on a record: `where` on a page, and what a `when` filter turns on. */
import type { V1 } from "./api.js";
import type { Fields, Filterable, Schema, TreeNames } from "./schema.js";

/** From and to. `gte` and `lte` include the value itself. */
export interface Between<V> {
  gte?: V;
  gt?: V;
  lte?: V;
  lt?: V;
}

type NamesOf<S extends Fields, T> = { [K in keyof S]: S[K] extends { type: T } ? K : never }[keyof S] & string;

/**
 * Values a record must have, by field. Every field named must match, and a list
 * of values is any of them: `{ brand: ["Nike", "Aldo"], price: { lte: 40 } }`.
 */
export type Match<S extends Fields> = {
  [K in Filterable<S, "text">]?: string | readonly string[] | undefined;
} & { [K in TreeNames<S>]?: string | readonly string[] | undefined } & {
  [K in NamesOf<S, "number">]?: number | readonly number[] | Between<number> | undefined;
} & { [K in NamesOf<S, "boolean">]?: boolean | undefined } & {
  [K in NamesOf<S, "date">]?: Between<string | Date> | undefined;
};

declare const condition: unique symbol;
/** A condition made by `and`, `or` or `not`. */
export interface Condition<S extends Fields = Fields> {
  readonly clause: V1.Clause;
  readonly [condition]?: S;
}

export type Where<S extends Fields> = Match<S> | Condition<S>;

export interface Conditions<S extends Fields> {
  /** Every one of these. */
  and(...all: Where<S>[]): Condition<S>;
  /** At least one of these. */
  or(...any: Where<S>[]): Condition<S>;
  /** Records this does not describe. */
  not(what: Where<S>): Condition<S>;
}

/** `and`, `or` and `not` for one schema, to write a `where` that values alone cannot. */
export function conditionsFor<S extends Fields>(_schema: Schema<S>): Conditions<S> {
  return conditions as unknown as Conditions<S>;
}

const isCondition = (what: object): what is Condition => "clause" in what && typeof what.clause === "object" && Object.keys(what).length === 1;

export const conditions: Conditions<Fields> = {
  and: (...all) => ({ clause: { bool: { filter: all.map(clauseOf) } } }),
  or: (...any) => ({ clause: { bool: { should: any.map(clauseOf), minimum_should_match: 1 } } }),
  not: (what) => ({ clause: { bool: { must_not: [clauseOf(what)] } } }),
};

/** A condition as the API's clause. */
export function clauseOf(what: Where<Fields>): V1.Clause {
  if (isCondition(what)) return what.clause;
  const all: V1.Clause[] = [];
  for (const [field, value] of Object.entries(what as { [field: string]: unknown })) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) all.push({ terms: { [field]: value } });
    else if (typeof value === "object") {
      const ends = Object.entries(value).filter(([, end]) => end !== undefined);
      if (ends.length > 0) {
        all.push({ range: { [field]: Object.fromEntries(ends.map(([key, end]) => [key, end instanceof Date ? end.toISOString() : end])) } });
      }
    } else all.push({ term: { [field]: value as string | number | boolean } });
  }
  return all.length === 1 ? all[0]! : { bool: { filter: all } };
}
