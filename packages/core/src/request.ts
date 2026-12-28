/** A search as the page has it, said as the API takes it. */
import type { V1 } from "./api.js";
import { clauseOf, type Where } from "./conditions.js";
import { asPerson, type Person } from "./events.js";
import type { Filter, FilterSet } from "./filters.js";
import type { Fields, SortOf, TextOf } from "./schema.js";
import { readRange, type SearchParams } from "./url.js";

/** The most results one search returns. */
export const LARGEST_PAGE = 200;

export interface SearchOptions<S extends Fields> {
  /** Results on a page. 20 unless you say otherwise. */
  size?: number | undefined;
  /** Locks the page to some of the records: a brand's page, what one shop sells. Counts follow it. */
  where?: Where<S> | readonly Where<S>[] | undefined;
  /** The order when the URL asks for none. Best match first when this is left out too. */
  sort?: SortOf<S> | undefined;
  /** How to read the query. `auto` uses words for a name or a code and meaning for a need. */
  mode?: V1.SearchAsk["mode"];
  /** Fields to return with the matching words marked. */
  highlight?: readonly TextOf<S>[] | undefined;
  /** Your own name for the part of your site this search is in, such as `shoes`. A person's taste is then read from what they did there. */
  group?: string | undefined;
  /** Beside `group`: `all` reads what they did in every part. */
  preferencesFrom?: "group" | "all" | undefined;
  /** Anything else `POST /v1/search` takes, sent as it is and after everything the SDK wrote. A `where` here narrows the page further, and takes nothing off its own. */
  ask?: Partial<V1.SearchAsk> | undefined;
}

/** Around a matched word. Characters no text holds, so splitting on them cannot go wrong. */
export const MARK = { open: "\uE000", close: "\uE001" } as const;

/** The name a `when` filter is counted under. Never a field's: those have no colon. */
export const countName = (filter: string) => `when:${filter}`;

const bandKey = ({ from, to }: { from?: number; to?: number }) => `${from ?? "*"}-${to ?? "*"}`;
export { bandKey };

export function sizeOf(options: { size?: number | undefined }): number {
  const { size = 20 } = options;
  if (!Number.isInteger(size) || size < 1 || size > LARGEST_PAGE) throw new Error(`"size" is a whole number from 1 to ${LARGEST_PAGE}`);
  return size;
}

/** How many results to ask for: a page, or as many pages as "load more" has asked for. */
export function rowsOf(params: SearchParams, size: number): number {
  if (params.rows === null) return size;
  return Math.max(size, Math.min(Math.ceil(params.rows / size) * size, Math.floor(LARGEST_PAGE / size) * size));
}

export function toSearchAsk<S extends Fields>(params: SearchParams, set: FilterSet, options: SearchOptions<S>, person: Person | null = null): V1.SearchAsk {
  const size = sizeOf(options);
  const { selection, clauses } = narrowed(params, set);
  const locks = options.where === undefined ? [] : ([options.where].flat() as Where<Fields>[]);
  // Beside the page's own and not in its place: a page locked to one company
  // that adds a condition here would otherwise search every company.
  const where = [...locks.map(clauseOf), ...clauses, ...[options.ask?.where ?? []].flat()];
  const sort = params.sort ?? options.sort;
  return {
    ...(params.query.trim() === "" ? {} : { query: params.query }),
    mode: options.mode ?? "auto",
    ...(Object.keys(selection).length === 0 ? {} : { filters: selection }),
    counts: countsOf(set),
    ...(sort === undefined ? {} : { sort }),
    ...(options.highlight === undefined || options.highlight.length === 0
      ? {}
      : { highlight: { fields: [...options.highlight], pre_tags: [MARK.open], post_tags: [MARK.close] } }),
    size: rowsOf(params, size),
    from: (params.page - 1) * size,
    ...(options.group === undefined ? {} : { group: options.group, ...(options.preferencesFrom === undefined ? {} : { preferences_from: options.preferencesFrom }) }),
    // The API takes one person, and `ask` may have named them.
    ...(named(options.ask) ? {} : asPerson(person)),
    ...options.ask,
    ...(where.length === 0 ? {} : { where }),
  };
}

const named = (ask: Partial<V1.SearchAsk> = {}) => ask.user_id !== undefined || ask.user_token !== undefined || ask.anonymous_id !== undefined;

/**
 * What is ticked, as the API's `filters` where it can be: those are the ticks a
 * filter's own counts do not follow, so the values beside a ticked one keep
 * their numbers. A condition, a custom clause and a second filter on the same
 * field have no such place and go in `where`.
 */
export function narrowed(params: SearchParams, set: FilterSet): { selection: V1.Selection; clauses: V1.Clause[] } {
  const selection: V1.Selection = {};
  const clauses: V1.Clause[] = [];
  for (const [name, filter] of Object.entries(set.filters)) {
    const values = params.filters[name];
    if (values === undefined || values.length === 0) continue;
    if (filter.kind === "when") clauses.push(filter.clause);
    else if (filter.kind === "custom") {
      const value = filter.read(values[0]!);
      if (value !== undefined) clauses.push(filter.clause(value));
    } else if (!Object.hasOwn(selection, filter.field)) selection[filter.field] = ticked(filter, values);
    else clauses.push(asClause(filter, values, set));
  }
  return { selection, clauses };
}

type OnField = Exclude<Filter, { kind: "when" | "custom" }>;

function ticked(filter: OnField, values: readonly string[]): V1.Selection[string] {
  switch (filter.kind) {
    case "bands":
      return values.map((label) => bandKey(filter.bands[label]!));
    case "range": {
      const { from, to } = readRange(values[0]!)!;
      return [{ ...(from === null ? {} : { gte: from }), ...(to === null ? {} : { lte: to }) }];
    }
    case "toggle":
      return [true];
    default:
      return [...values];
  }
}

function asClause(filter: OnField, values: readonly string[], set: FilterSet): V1.Clause {
  const any = ticked(filter, values);
  if (filter.kind === "bands") {
    return clauseOf({
      clause: {
        bool: {
          should: values.map((label) => {
            const { from, to } = filter.bands[label]!;
            return { range: { [filter.field]: { ...(from === undefined ? {} : { gte: from }), ...(to === undefined ? {} : { lt: to }) } } };
          }),
          minimum_should_match: 1,
        },
      },
    });
  }
  if (filter.kind === "range") return { range: { [filter.field]: any[0] as { gte?: number; lte?: number } } } as V1.Clause;
  if (set.schema.fields[filter.field]?.type === "date") {
    throw new Error(`two filters are on "${filter.field}", a date; a page takes one of them`);
  }
  return { terms: { [filter.field]: any as string[] } };
}

/** Counts for the filters this page offers and nothing else. */
export function countsOf(set: FilterSet): NonNullable<V1.SearchAsk["counts"]> {
  const counts: { [name: string]: V1.CountAsk } = {};
  for (const [name, filter] of Object.entries(set.filters)) {
    if (filter.kind === "custom") continue;
    if (filter.kind === "when") counts[countName(name)] = { where: filter.clause };
    else counts[filter.field] = { ...counts[filter.field], ...oneCount(filter, set) };
  }
  return Object.keys(counts).length === 0 ? false : counts;
}

function oneCount(filter: OnField, set: FilterSet): V1.CountAsk {
  switch (filter.kind) {
    case "bands":
      return { ranges: Object.values(filter.bands).map(({ from, to }) => ({ ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }) })) };
    case "range":
      return { stats: true };
    case "toggle":
      return {};
    default:
      return filter.limit === undefined || set.schema.fields[filter.field]?.type === "date" ? {} : { size: filter.limit };
  }
}
