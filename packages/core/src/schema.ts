/**
 * What a record is, said once.
 *
 * Everything else is typed from it: the records you send, the hits you get
 * back, the fields you can filter and sort by.
 */
import type { V1 } from "./api.js";

interface TextField {
  type: "text";
  /** Found by its words. A weight above 1 counts for more, below 1 for less. */
  search?: boolean | { weight: number };
  /** Read for search by meaning. A searched field is, unless this is `false`. */
  meaning?: boolean;
  /** Can be used in a filter and in `where`. */
  filter?: boolean;
  /** The field holds a list of texts, such as the sizes a shirt comes in. */
  list?: true;
  /** A record may leave it out, or hold `null`. */
  optional?: true;
  sort?: never;
}

interface NumberField {
  type: "number";
  /** Can be used in a filter. */
  filter?: boolean;
  /** Results can be ordered by it. */
  sort?: boolean;
  optional?: true;
  search?: never;
  meaning?: never;
  list?: never;
}

interface DateField {
  type: "date";
  /** Can be used in a filter, counted by this step. `true` counts by month. */
  filter?: boolean | V1.DateStep;
  sort?: boolean;
  optional?: true;
  search?: never;
  meaning?: never;
  list?: never;
}

interface BooleanField {
  type: "boolean";
  filter?: boolean;
  sort?: boolean;
  optional?: true;
  search?: never;
  meaning?: never;
  list?: never;
}

/**
 * Categories inside categories, made from text fields a record already has:
 * `from: ["department", "group"]` is `Women`, and `Women > Shoes` inside it.
 * The records you send do not carry this field. The SDK writes it.
 */
interface TreeField {
  type: "tree";
  /** The fields that hold each level, the widest first. */
  from: readonly string[];
}

export type Field = TextField | NumberField | DateField | BooleanField | TreeField;
export type Fields = { readonly [name: string]: Field };

/** Settings of the dataset that `push` applies with the schema. What you leave out is left as it is. */
export interface SchemaOptions<Id extends string = string> {
  /** The field that tells one record from another. `id` unless you say otherwise. */
  id?: Id;
  /** Search by meaning: `true` turns it on, `false` turns it off. */
  meaning?: boolean;
  /** Words that mean the same, such as `[["sneakers", "trainers"]]`. The whole list. */
  synonyms?: readonly (readonly string[])[];
  /** The websites whose pages may search with the client key. The whole list. */
  origins?: readonly string[];
}

declare const rows: unique symbol;

export interface Schema<S extends Fields = Fields, Id extends string = string, Row = unknown> {
  readonly fields: S;
  readonly id: Id;
  readonly options: SchemaOptions<Id>;
  /**
   * The same schema, with the columns your source sends and the schema does not
   * name typed on every hit. Import the source as a type, so that the code that
   * reads your database stays out of the app:
   *
   * ```ts
   * import type source from "./source";
   * createServerSearch(products.rowsFrom<typeof source>(), { filters });
   * ```
   */
  rowsFrom<From extends { readonly schema: Schema }>(): Schema<S, Id, RowOf<From>>;
  readonly [rows]?: Row;
}

/** What one row of a source holds. */
export type RowOf<From> = From extends { readonly read: () => infer R }
  ? Awaited<R> extends readonly (infer Row)[]
    ? Row
    : R extends AsyncIterable<infer Row | readonly (infer Row)[]>
      ? Row
      : never
  : never;

type TextNames<S> = { [K in keyof S]: S[K] extends { type: "text"; list?: never } ? K : never }[keyof S];
/** A tree's levels have to be text fields of the same schema. */
type WithLevels<S> = {
  [K in keyof S]: S[K] extends { type: "tree" } ? { type: "tree"; from: readonly TextNames<S>[] } : S[K];
};

/**
 * Describe your records.
 *
 * ```ts
 * export const products = defineSchema({
 *   name:     { type: "text", search: { weight: 3 } },
 *   brand:    { type: "text", search: true, filter: true },
 *   price:    { type: "number", filter: true, sort: true },
 *   in_stock: { type: "boolean", filter: true },
 * });
 * ```
 *
 * A record may carry fields that are not here. They are stored and come back
 * with every hit, and they cannot be searched, filtered or sorted by.
 */
export function defineSchema<const S extends Fields, const Id extends string = "id">(
  fields: S & WithLevels<S>,
  options: SchemaOptions<Id> = {},
): Schema<S, Id> {
  const id = (options.id ?? "id") as Id;
  for (const [name, field] of Object.entries(fields as Fields)) {
    if (name === id) throw new Error(`"${name}" is the id of a record; leave it out of the fields`);
    if (name.startsWith("ns_")) throw new Error(`"${name}" starts with "ns_", which is reserved; choose another name`);
    if (field.type !== "tree") continue;
    if (field.from.length === 0) throw new Error(`the tree "${name}" needs at least one field in "from"`);
    for (const level of field.from) {
      if ((fields as Fields)[level]?.type !== "text") throw new Error(`the tree "${name}" is made from "${level}", which is not a text field`);
    }
  }
  const schema: Schema<S, Id> = {
    fields: fields as S,
    id,
    options,
    rowsFrom: <From extends { readonly schema: Schema }>() => schema as unknown as Schema<S, Id, RowOf<From>>,
  };
  return schema;
}

// -- types read from a schema -------------------------------------------------

export type Pretty<T> = { [K in keyof T]: T[K] } & {};

type ValueOf<F> = F extends { type: "text"; list: true }
  ? readonly string[]
  : F extends { type: "text" }
    ? string
    : F extends { type: "number" }
      ? number
      : F extends { type: "boolean" }
        ? boolean
        : F extends { type: "date" }
          ? string
          : never;
/** What may be sent for a field: a date is also taken as a `Date`. */
type Sent<F> = F extends { type: "date" } ? string | Date : ValueOf<F>;

type Own<S> = { [K in keyof S as S[K] extends { type: "tree" } ? never : K]: S[K] };
type Must<S> = { [K in keyof S as S[K] extends { optional: true } ? never : K]: S[K] };
type May<S> = { [K in keyof S as S[K] extends { optional: true } ? K : never]: S[K] };

/** A record as you send it: the id and every field of the schema that is not `optional`. */
export type RecordOf<T> = T extends Schema<infer S, infer Id, infer _Row>
  ? Pretty<
      { [K in Id]: string | number } & { -readonly [K in keyof Must<Own<S>>]: Sent<S[K & keyof S]> } & {
        -readonly [K in keyof May<Own<S>>]?: Sent<S[K & keyof S]> | null | undefined;
      }
    >
  : never;

/** What a value is after it has been JSON. */
type AfterJson<T> = T extends Date
  ? string
  : T extends string | number | boolean | null
    ? T
    : T extends readonly (infer I)[]
      ? AfterJson<I>[]
      : T extends object
        ? { [K in keyof T]: AfterJson<T[K]> }
        : never;

type Stored<S extends Fields, Id extends string> = { [K in Id]: string | number } & {
  -readonly [K in keyof Must<Own<S>>]: ValueOf<S[K & keyof S]>;
} & { -readonly [K in keyof May<Own<S>>]?: ValueOf<S[K & keyof S]> | null };

/** The row's columns the schema does not name. Each may be missing: a record sent before the column existed has none. */
type Rest<S, Id, R> = { [K in keyof R as K extends keyof S | Id ? never : K]?: AfterJson<Exclude<R[K], undefined>> };

/** A record as it comes back in a hit: the schema's fields and, with `rowsFrom`, the row's other columns. */
export type DocumentOf<T> = T extends Schema<infer S, infer Id, infer Row>
  ? Pretty<Stored<S, Id> & (unknown extends Row ? unknown : Rest<S, Id, Row>)>
  : never;

/** The fields of these types that are declared with `filter`. */
export type Filterable<S extends Fields, Type extends Field["type"]> = {
  [K in keyof S]: S[K] extends { type: Type; filter: false | undefined }
    ? never
    : S[K] extends { type: Type; filter: true | string }
      ? K
      : never;
}[keyof S] &
  string;
/** The text fields that are searched. */
export type TextOf<S extends Fields> = { [K in keyof S]: S[K] extends { type: "text"; search: true | object } ? K : never }[keyof S] & string;
export type TreeNames<S extends Fields> = { [K in keyof S]: S[K] extends { type: "tree" } ? K : never }[keyof S] & string;
export type Sortable<S extends Fields> = { [K in keyof S]: S[K] extends { sort: true } ? K : never }[keyof S] & string;
/** An order: `price` from the lowest, `-price` from the highest. */
export type SortOf<S extends Fields> = Sortable<S> | `-${Sortable<S>}`;

// -- the schema and its records, as the API takes them -------------------------

/** Between the levels of a tree's path. */
export const LEVEL = " > ";

/** The fields the API has to be told of. One with no use is stored and returned without being declared. */
export function toApiFields(schema: Schema): V1.SchemaFieldAsk[] {
  const out: V1.SchemaFieldAsk[] = [];
  for (const [name, field] of Object.entries(schema.fields)) {
    switch (field.type) {
      case "text":
        if (!field.search && !field.filter) break;
        out.push({
          name,
          type: "text",
          search: field.search ?? false,
          ...(field.search ? { meaning: field.meaning ?? true } : {}),
          filter: field.filter ?? false,
        });
        break;
      case "tree":
        out.push({ name, type: "text", search: false, filter: true });
        break;
      case "date":
        if (!field.filter && !field.sort) break;
        out.push({
          name,
          type: "date",
          filter: typeof field.filter === "string" ? { kind: "date", interval: field.filter } : (field.filter ?? false),
          sort: field.sort ?? false,
        });
        break;
      default:
        if (!field.filter && !field.sort) break;
        out.push({ name, type: field.type, filter: field.filter ?? false, sort: field.sort ?? false });
    }
  }
  return out;
}

/**
 * A record with its trees written in: every path the record is under, so that a
 * filter on `Women` finds what is under `Women > Shoes` as well.
 */
export function toApiRecord(schema: Schema, record: { readonly [field: string]: unknown }): V1.Document {
  const out: { [field: string]: unknown } = { ...record };
  for (const [name, field] of Object.entries(schema.fields)) {
    if (field.type !== "tree") continue;
    const paths: string[] = [];
    for (const level of field.from) {
      const value = record[level];
      if (typeof value !== "string" || value === "") break;
      paths.push(paths.length === 0 ? value : paths[paths.length - 1] + LEVEL + value);
    }
    out[name] = paths;
  }
  return out as V1.Document;
}
