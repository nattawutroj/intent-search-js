/** Getting the schema and the records into a dataset, from a server or a script. */
import type { V1 } from "./api.js";
import { IntentSearchError, type Client } from "./client.js";
import { toApiFields, toApiRecord, type DocumentOf, type Fields, type RecordOf, type Schema } from "./schema.js";
import { batches, type Source } from "./source.js";

// -- one record at a time --------------------------------------------------------

export interface SaveOptions {
  /** Whether search has the change when this returns. `false` leaves it for the next `publish`. */
  publish?: boolean | undefined;
}

export interface Records<T, D> {
  /** Add records, or replace those with the same id. */
  save(records: T | readonly T[], options?: SaveOptions): Promise<{ readonly changed: number }>;
  remove(ids: string | number | readonly (string | number)[], options?: SaveOptions): Promise<{ readonly removed: number }>;
  /** One record as it is stored. `null` when there is none. */
  get(id: string | number): Promise<D | null>;
  /** Everything saved or removed with `publish: false`, put in search at once. */
  publish(): Promise<{ readonly sent: number; readonly deleted: number }>;
}

/**
 * Records, one at a time or a few together, for the moment your database changes.
 *
 * ```ts
 * await db.update(products).set({ price }).where(eq(products.id, id));
 * await records.save(await db.products.find(id));
 * ```
 */
export function createRecords<S extends Fields, Id extends string, Row>(
  schema: Schema<S, Id, Row>,
  client: () => Client,
): Records<RecordOf<Schema<S, Id, Row>>, DocumentOf<Schema<S, Id, Row>>> {
  const plain = schema as unknown as Schema;
  const publish = async () => {
    const { sent, deleted } = await client().call("POST /v1/sync");
    return { sent, deleted };
  };
  return {
    publish,
    async save(records, options = {}) {
      let changed = 0;
      const all = (Array.isArray(records) ? records : [records]) as { [field: string]: unknown }[];
      for await (const batch of batches(all, (record) => toApiRecord(plain, record))) {
        changed += (await client().call("POST /v1/documents", { documents: batch as V1.Document[] })).changed;
      }
      if (options.publish !== false && all.length > 0) await publish();
      return { changed };
    },
    async remove(ids, options = {}) {
      let removed = 0;
      const all = ([ids].flat() as (string | number)[]).map(String);
      for (let at = 0; at < all.length; at += 5_000) {
        removed += (await client().call("POST /v1/documents/remove", { ids: all.slice(at, at + 5_000) })).removed;
      }
      if (options.publish !== false && all.length > 0) await publish();
      return { removed };
    },
    async get(id) {
      try {
        return (await client().call("GET /v1/documents/:id", undefined, { path: { id } })).document as DocumentOf<Schema<S, Id, Row>>;
      } catch (error) {
        if (error instanceof IntentSearchError && error.code === "record_not_found") return null;
        throw error;
      }
    },
  };
}

// -- every record ------------------------------------------------------------------

export interface SyncOptions {
  /**
   * Remove the records your source no longer has. Without it they are counted
   * and left. A function is asked first, with how many there are.
   */
  delete?: boolean | ((missing: number) => boolean | Promise<boolean>) | undefined;
  /** Remove them even when they are more than half of the dataset. */
  force?: boolean | undefined;
  /** Told after every request. */
  onProgress?: ((now: SyncProgress) => void) | undefined;
}

export interface SyncProgress {
  readonly step: "sending" | "publishing" | "removing";
  /** Records read from the source so far. */
  readonly read: number;
}

export interface SyncReport {
  /** Different records the source has. */
  readonly records: number;
  /** New, or not as they were. */
  readonly changed: number;
  /** In the dataset and not in the source. With `delete` these are gone. */
  readonly missing: number;
  readonly deleted: number;
  /** How many times the source gave an id it had given before. The last one is kept. */
  readonly repeated: number;
  /** Values that are not of the type the schema says: kept in the record, and not found by a search. */
  readonly misfits: readonly { readonly field: string; readonly count: number }[];
  /** Columns the schema does not name. They are stored, and whoever searches can read them. */
  readonly extra: readonly string[];
}

/** Records gone from the source, more than half of what is there: a query that failed looks the same. */
export class TooManyMissing extends Error {
  override readonly name = "TooManyMissing";
  constructor(
    readonly records: number,
    readonly stored: number,
  ) {
    super(`the source has ${records} records and the dataset ${stored}: more than half would be removed. If that is right, sync with "force"`);
  }
}

/**
 * Send every record of a source. What has not changed since last time is neither
 * published nor counted as a write, so sending everything again is the way to
 * run it, on a schedule or by hand, and also to go on after one that stopped.
 */
export async function sync(client: Client, source: Source<any, any, any>, options: SyncOptions = {}): Promise<SyncReport> {
  const schema = source.schema as Schema;
  const { onProgress = () => {} } = options;
  const before = await client.call("GET /v1/schema");
  // Records sent to a dataset with no schema would have one guessed from them.
  if (before.fields.length === 0) await push(client, schema);

  const ids = new Set<string>();
  const misfits = new Map<string, number>();
  const extra = new Set<string>();
  let read = 0;
  let changed = 0;
  const shape = (row: { [field: string]: unknown }) => {
    read++;
    ids.add(idOf(row[schema.id]));
    for (const column in row) if (column !== schema.id && !(column in schema.fields)) extra.add(column);
    return toApiRecord(schema, row);
  };
  for await (const batch of batches(source.read(), shape)) {
    const reply = await client.call("POST /v1/documents", { documents: batch as V1.Document[] });
    changed += reply.changed;
    for (const [field, { indexed_as, not_indexed }] of Object.entries(reply.report)) {
      if (indexed_as !== null && not_indexed > 0) misfits.set(field, (misfits.get(field) ?? 0) + not_indexed);
    }
    onProgress({ step: "sending", read });
  }
  if (read > 0) {
    onProgress({ step: "publishing", read });
    await client.call("POST /v1/sync");
  }
  const stored = (await client.call("GET /v1/schema")).documents.stored;
  const missing = Math.max(0, stored - ids.size);
  let deleted = 0;
  if (options.delete && missing > 0) {
    const refuse = (gone: number) => {
      if (options.force !== true && gone > stored / 2) throw new TooManyMissing(ids.size, stored);
    };
    refuse(missing);
    if (options.delete === true || (await options.delete(missing))) {
      onProgress({ step: "removing", read });
      const gone = await idsNotIn(client, ids);
      // Asked of the ids too: what is removed is this list, and not the number.
      refuse(gone.length);
      deleted = await removeAll(client, gone);
    }
  }
  return {
    records: ids.size,
    changed,
    missing,
    deleted,
    repeated: read - ids.size,
    misfits: [...misfits].map(([field, count]) => ({ field, count })),
    extra: [...extra],
  };
}

/** An id as the API reads it out of the JSON, where a value may say itself in its own way. */
function idOf(value: unknown): string {
  const own = (value as { toJSON?: () => unknown } | null | undefined)?.toJSON;
  return String(typeof own === "function" ? own.call(value) : value);
}

/** The ids of the dataset's records that are not in `ids`. */
async function idsNotIn(client: Client, ids: ReadonlySet<string>): Promise<string[]> {
  const gone: string[] = [];
  let after: string | undefined;
  do {
    const page = await client.call("GET /v1/documents", { size: 5_000, ...(after === undefined ? {} : { after }) });
    for (const id of page.ids) if (!ids.has(id)) gone.push(id);
    after = page.next;
  } while (after !== undefined);
  return gone;
}

/**
 * Take records away, and no others: the ones that stay are neither sent nor
 * counted as writes. Searches lose them all at once, at the sync that ends it.
 */
async function removeAll(client: Client, ids: readonly string[]): Promise<number> {
  let removed = 0;
  for (let i = 0; i < ids.length; i += 1_000) {
    removed += (await client.call("POST /v1/documents/remove", { ids: ids.slice(i, i + 1_000) })).removed;
  }
  if (ids.length > 0) await client.call("POST /v1/sync");
  return removed;
}

// -- the schema and the settings ------------------------------------------------------

export interface PushReport {
  /** Fields that change, from what to what. */
  readonly fields: readonly V1.FieldChange[];
  readonly id: { readonly from: string; readonly to: string } | null;
  /** Whether every record has to be indexed again. Searches go on meanwhile. */
  readonly reindex: boolean;
  readonly records: number;
  /** Settings that change: `meaning`, `synonyms`, `origins`. */
  readonly settings: readonly string[];
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What `push` would change, with nothing changed. */
export async function compare(client: Client, schema: Schema<any, any, any>): Promise<PushReport> {
  const { synonyms, origins, meaning } = schema.options;
  const [plan, hasSynonyms, hasOrigins, vectors] = await Promise.all([
    client.call("PUT /v1/schema", { id_field: schema.id, fields: toApiFields(schema as Schema), dry_run: true }) as Promise<V1.SchemaDryRun>,
    synonyms && client.call("GET /v1/synonyms"),
    origins && client.call("GET /v1/origins"),
    meaning === undefined ? undefined : client.call("GET /v1/vectors"),
  ]);
  return {
    fields: plan.changes,
    id: plan.id_field ?? null,
    reindex: plan.reindex,
    records: plan.documents,
    settings: [
      ...(vectors !== undefined && vectors.enabled !== meaning ? ["meaning"] : []),
      ...(hasSynonyms && !same(hasSynonyms.groups, synonyms) ? ["synonyms"] : []),
      ...(hasOrigins && !same([...hasOrigins.origins].sort(), [...origins!].sort()) ? ["origins"] : []),
    ],
  };
}

/** Make the dataset what the schema says. Only what differs is sent. */
export async function push(client: Client, schema: Schema<any, any, any>): Promise<PushReport> {
  const plan = await compare(client, schema);
  const { synonyms, origins, meaning } = schema.options;
  if (plan.fields.length > 0 || plan.id !== null) {
    await client.call("PUT /v1/schema", { id_field: schema.id, fields: toApiFields(schema as Schema) });
  }
  if (plan.settings.includes("synonyms")) await client.call("PUT /v1/synonyms", { groups: synonyms!.map((group) => [...group]) });
  if (plan.settings.includes("origins")) await client.call("PUT /v1/origins", { origins: [...origins!] });
  if (plan.settings.includes("meaning")) await client.call("PUT /v1/vectors", { enabled: meaning! });
  return plan;
}

/** A dataset that is there already, written as the code that describes it. */
export async function pull(client: Client, name = "products"): Promise<string> {
  const [schema, { groups }, { origins }, vectors] = await Promise.all([
    client.call("GET /v1/schema"),
    client.call("GET /v1/synonyms"),
    client.call("GET /v1/origins"),
    client.call("GET /v1/vectors"),
  ]);
  const key = (field: string) => (/^[A-Za-z_$][\w$]*$/.test(field) ? field : JSON.stringify(field));
  const fields = schema.fields.map((field) => {
    const says = [`type: "${field.type}"`];
    if (field.search !== false) says.push(field.search.weight === 1 ? "search: true" : `search: { weight: ${field.search.weight} }`);
    if (field.search !== false && !field.meaning) says.push("meaning: false");
    if (field.filter !== false) says.push(field.filter.kind === "date" ? `filter: "${field.filter.interval}"` : "filter: true");
    if (field.sort) says.push("sort: true");
    // Whether every record has a value is not something a dataset says.
    says.push("optional: true");
    return `    ${key(field.name)}: { ${says.join(", ")} },`;
  });
  const options = [
    ...(schema.id_field === "id" ? [] : [`    id: ${JSON.stringify(schema.id_field)},`]),
    `    meaning: ${vectors.enabled},`,
    ...(groups.length === 0 ? [] : [`    synonyms: ${JSON.stringify(groups)},`]),
    ...(origins.length === 0 ? [] : [`    origins: ${JSON.stringify(origins)},`]),
  ];
  return [
    'import { defineSchema } from "@intent-search/nextjs";',
    "",
    `export const ${name} = defineSchema(`,
    "  {",
    ...fields,
    "  },",
    "  {",
    ...options,
    "  },",
    ");",
    "",
  ].join("\n");
}
