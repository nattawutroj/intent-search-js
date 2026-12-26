/** Where the records come from: your database, read by your own code. */
import type { Pretty, RecordOf, Schema } from "./schema.js";
import type { Fields } from "./schema.js";

type Rows<Row> = readonly Row[] | Promise<readonly Row[]> | AsyncIterable<Row | readonly Row[]>;

export interface Source<S extends Fields = Fields, Id extends string = string, Row = unknown> {
  readonly schema: Schema<S, Id>;
  readonly read: () => Rows<Row>;
}

/**
 * Say how to read every record.
 *
 * ```ts
 * export default defineSource(products, () => db.query.products.findMany());
 * ```
 *
 * For a table too big to hold at once, yield it a page at a time:
 *
 * ```ts
 * export default defineSource(products, async function* () {
 *   for (let after = ""; ; ) {
 *     const rows = await db.products.page({ after, limit: 1000 });
 *     if (rows.length === 0) return;
 *     yield rows;
 *     after = rows.at(-1)!.id;
 *   }
 * });
 * ```
 *
 * A row may hold more than the schema names. Every column is sent, and comes
 * back with every hit, so leave out what a visitor must not see.
 */
export function defineSource<S extends Fields, Id extends string, Row extends Pretty<RecordOf<Schema<S, Id>>>>(
  schema: Schema<S, Id>,
  read: () => Promise<readonly Row[]> | AsyncIterable<Row | readonly Row[]>,
): { readonly schema: Schema<S, Id>; readonly read: () => Promise<readonly Row[]> | AsyncIterable<Row | readonly Row[]> } {
  return { schema, read };
}

/** At most this much in one request. The API takes 5,000 records and 32 MB. */
const MOST_RECORDS = 1_000;
const MOST_BYTES = 8 * 1024 * 1024;

/** Every record of a source, in requests of a size that is quick to send again. */
export async function* batches<Row>(rows: Rows<Row>, shape: (row: Row) => object): AsyncGenerator<object[]> {
  let batch: object[] = [];
  let bytes = 0;
  for await (const some of Symbol.asyncIterator in rows ? rows : [await rows]) {
    for (const row of Array.isArray(some) ? (some as readonly Row[]) : [some as Row]) {
      const record = shape(row);
      const size = JSON.stringify(record).length;
      if (batch.length > 0 && (batch.length >= MOST_RECORDS || bytes + size > MOST_BYTES)) {
        yield batch;
        batch = [];
        bytes = 0;
      }
      batch.push(record);
      bytes += size;
    }
  }
  if (batch.length > 0) yield batch;
}
