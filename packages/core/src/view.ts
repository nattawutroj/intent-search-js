/**
 * What a page draws: the hits, and each filter with its values, how many
 * records have each, and how to change it.
 *
 * "How to change it" is a link when the page is drawn on a server and a
 * function when it is drawn in the browser. Everything else is the same.
 */
import type { V1 } from "./api.js";
import type { IntentSearchError } from "./client.js";
import type { HitRef } from "./events.js";
import type { AnyOf, Bands, Custom, Filter, FilterSet, Filters, OneOf, Range, Toggle, Tree, When } from "./filters.js";
import { bandKey, countName, LARGEST_PAGE, MARK, rowsOf } from "./request.js";
import { LEVEL, type Fields, type Schema, type SortOf } from "./schema.js";
import { rangeInputs, readRange, writeRange, type SearchParams } from "./url.js";

export type How = "links" | "actions";
type Go<H extends How> = H extends "links" ? { readonly href: string } : { toggle(): void };
type Setting<H extends How, A extends unknown[]> = H extends "links" ? { hrefFor(...to: A): string } : { set(...to: A): void };
type Clearing<H extends How> = H extends "links" ? { readonly clearHref: string } : { clear(): void };

export type Option<V, H extends How> = {
  readonly value: V;
  /** How many records have it, with everything else that is ticked. `null` when it was not counted. */
  readonly count: number | null;
  readonly selected: boolean;
} & Go<H>;

export type TreeOption<H extends How> = Option<string, H> & {
  /** Every level down to this one: `Women > Shoes`. `value` is the last. */
  readonly path: string;
  readonly children: readonly TreeOption<H>[];
};

export type ListView<H extends How> = {
  readonly options: readonly Option<string, H>[];
  readonly values: readonly string[];
  /** How many values were left out of `options`. */
  readonly more: number;
} & Clearing<H> &
  Setting<H, [values: readonly string[]]>;

export type ChoiceView<H extends How> = {
  readonly options: readonly Option<string, H>[];
  readonly value: string | null;
  readonly more: number;
} & Clearing<H> &
  Setting<H, [value: string | null]>;

export type BandsView<Label extends string, H extends How> = {
  readonly options: readonly Option<Label, H>[];
  readonly values: readonly Label[];
} & Clearing<H>;

export type RangeView<H extends How> = {
  /** The least and the most of the records this filter has to choose from. `null` when none has a number. */
  readonly min: number | null;
  readonly max: number | null;
  /** What is asked for now. `null` is no limit on that side. */
  readonly from: number | null;
  readonly to: number | null;
} & Clearing<H> &
  Setting<H, [from: number | null, to: number | null]> &
  (H extends "links" ? { readonly form: RangeForm } : unknown);

/** For a `<form>` with two inputs, which needs no JavaScript. */
export interface RangeForm {
  /** What to call each input. Either may be left empty. */
  readonly from: string;
  readonly to: string;
  /** What else the search has, to put in the form as hidden inputs. */
  readonly hidden: readonly { readonly name: string; readonly value: string }[];
}

export type SwitchView<H extends How> = {
  readonly on: boolean;
  /** How many records turning it on would leave. */
  readonly count: number | null;
} & Go<H>;

export type TreeView<H extends How> = {
  readonly options: readonly TreeOption<H>[];
  readonly values: readonly string[];
} & Clearing<H>;

export type CustomView<V, H extends How> = { readonly value: V | null } & Clearing<H> & Setting<H, [value: V | null]>;

export type ViewOf<F, H extends How> = F extends AnyOf
  ? ListView<H>
  : F extends OneOf
    ? ChoiceView<H>
    : F extends Bands<infer Label>
      ? BandsView<Label, H>
      : F extends Range
        ? RangeView<H>
        : F extends Toggle | When
          ? SwitchView<H>
          : F extends Tree
            ? TreeView<H>
            : F extends Custom<infer V>
              ? CustomView<V, H>
              : never;

export type Views<F extends Filters, H extends How> = { readonly [K in keyof F]: ViewOf<F[K], H> };

/** One thing that is ticked, to show above the results with a way to take it off. */
export type ActiveFilter<F extends Filters, H extends How> = {
  readonly filter: keyof F & string;
  /** What to show: a value, a band's label, `15–40`, or a switch's own name. */
  readonly label: string;
  readonly value: string;
} & Go<H>;

/**
 * - `ok`: results for what was asked.
 * - `closest`: nothing matched as typed, and these are the nearest.
 * - `filtered_out`: there are results, and what is ticked leaves none.
 * - `empty`: there are none.
 * - `unavailable`: the search could not be made now. `error` says why.
 */
export type ResultState = "ok" | "closest" | "filtered_out" | "empty" | "unavailable";

export interface Piece {
  readonly text: string;
  /** Whether this piece is what matched. */
  readonly match: boolean;
}

export interface Hit<D> {
  readonly id: string;
  /** The record, typed by the schema. */
  readonly document: D;
  /** The columns the record came with that the schema does not name. */
  readonly extra: { readonly [field: string]: unknown };
  readonly matched: V1.Hit["matched"];
  readonly score: number;
  /** Where it stands in the results, counted from 1. */
  readonly position: number;
  /** This result, for the events that follow: `{ type: "add_to_cart", ...hit.ref }`. */
  readonly ref: HitRef;
  /** With `highlight`: each field's fragments, cut into what matched and what is around it. */
  readonly highlight: { readonly [field: string]: readonly (readonly Piece[])[] };
}

export type Results<D, F extends Filters, S extends Fields, H extends How> = {
  readonly state: ResultState;
  readonly query: string;
  readonly hits: readonly Hit<D>[];
  readonly total: number;
  /** `false` when `total` is "at least". */
  readonly totalIsExact: boolean;
  readonly filters: Views<F, H>;
  readonly activeFilters: readonly ActiveFilter<F, H>[];
  /** The order asked for. `null` is best match first. */
  readonly sort: SortOf<S> | null;
  readonly page: number;
  readonly pageCount: number;
  readonly queryId: string | null;
  /** Something the plan or the moment left out, such as a search by meaning past the month's quota. */
  readonly degraded: V1.Degraded | null;
  /** Only when `state` is `unavailable`. */
  readonly error: IntentSearchError | null;
  /** The API's reply as it came. */
  readonly reply: V1.SearchReply | null;
} & (H extends "links"
  ? {
      /** The same search with nothing ticked. */
      readonly clearHref: string;
      sortHref(sort: SortOf<S> | null): string;
      readonly prevHref: string | null;
      readonly nextHref: string | null;
      /** The same page with one more page of results under it. `null` at the end, and at 200 results. */
      readonly moreHref: string | null;
      /** Page numbers around this one, with the first and the last. */
      readonly pages: readonly { readonly page: number; readonly current: boolean; readonly href: string }[];
    }
  : {});

// -- drawing -------------------------------------------------------------------

export type Change = (now: SearchParams) => SearchParams;

/** How a change is offered: as a link, or as a function that makes it. */
export interface Offer {
  go(change: Change): object;
  setting(change: (...to: never[]) => Change): object;
  clearing(change: Change): object;
  /** What a form for one range needs. Only where changes are links. */
  form(name: string): object;
}

export const asLinks = (now: SearchParams, url: (then: SearchParams) => string): Offer => ({
  go: (change) => ({ href: url(change(now)) }),
  setting: (change) => ({ hrefFor: (...to: never[]) => url(change(...to)(now)) }),
  clearing: (change) => ({ clearHref: url(change(now)) }),
  form: (name) => {
    const rest = url(put(name, [])(now));
    const hidden = [...new URLSearchParams(rest.slice(rest.indexOf("?") + 1))].map(([key, value]) => ({ name: key, value }));
    return { form: { ...rangeInputs(name), hidden } };
  },
});

export const asActions = (make: (change: Change) => void): Offer => ({
  go: (change) => ({ toggle: () => make(change) }),
  setting: (change) => ({ set: (...to: never[]) => make(change(...to)) }),
  clearing: (change) => ({ clear: () => make(change) }),
  form: () => ({}),
});

/** A filter's values, replaced. A page of other results starts at the first. */
export const put =
  (name: string, values: readonly string[]): Change =>
  (now) => ({ ...now, filters: { ...now.filters, [name]: values }, page: 1, rows: null });

/** A value, ticked or taken off. */
export const flip =
  (name: string, filter: Filter, value: string): Change =>
  (now) => {
    const had = now.filters[name] ?? [];
    const many = filter.kind === "anyOf" || filter.kind === "bands" || (filter.kind === "tree" && filter.multiple === true);
    const then = had.includes(value) ? had.filter((v) => v !== value) : many ? [...had, value] : [value];
    return put(name, then)(now);
  };

export const clearAll: Change = (now) => ({ ...now, filters: {}, page: 1, rows: null });

type Counted = { readonly [name: string]: V1.Aggregation } | undefined;

export function drawFilters<F extends Filters, H extends How>(set: FilterSet<F>, params: SearchParams, reply: V1.SearchReply | null, offer: Offer): Views<F, H> {
  return Object.fromEntries(
    Object.entries(set.filters).map(([name, filter]) => [name, drawOne(name, filter, params.filters[name] ?? [], reply?.aggregations, offer)]),
  ) as unknown as Views<F, H>;
}

const listOf = (counted: Counted, name: string): V1.Buckets | undefined => {
  const found = counted?.[name];
  return found !== undefined && "buckets" in found ? found : undefined;
};

function drawOne(name: string, filter: Filter, values: readonly string[], counted: Counted, offer: Offer): object {
  const clear = offer.clearing(put(name, []));
  const option = (value: string, count: number | null) => ({ value, count, selected: values.includes(value), ...offer.go(flip(name, filter, value)) });
  switch (filter.kind) {
    case "anyOf":
    case "oneOf": {
      const list = listOf(counted, filter.field);
      const options = (list?.buckets ?? []).map((bucket) => option(bucket.key, bucket.count));
      // A ticked value that is not among those counted still has to be there to take off. When every value was counted it has none.
      const rest = list?.other_values === 0 ? 0 : null;
      for (const value of values) if (!options.some((o) => o.value === value)) options.push(option(value, rest));
      const { sort } = filter;
      if (sort === "value") options.sort((a, b) => a.value.localeCompare(b.value, undefined, { numeric: true }));
      else if (typeof sort === "object") {
        const place = (value: string) => (sort.includes(value) ? sort.indexOf(value) : sort.length);
        options.sort((a, b) => place(a.value) - place(b.value));
      }
      const shared = { options, more: list?.other_values ?? 0, ...clear };
      return filter.kind === "anyOf"
        ? { ...shared, values, ...offer.setting((to: readonly string[]) => put(name, to)) }
        : { ...shared, value: values[0] ?? null, ...offer.setting((to: string | null) => put(name, to ? [to] : [])) };
    }
    case "bands": {
      const buckets = new Map(listOf(counted, filter.field)?.buckets.map((bucket) => [bucket.key, bucket.count]));
      return { options: Object.entries(filter.bands).map(([label, band]) => option(label, buckets.get(bandKey(band)) ?? null)), values, ...clear };
    }
    case "range": {
      const list = listOf(counted, filter.field);
      return {
        min: list?.min ?? null,
        max: list?.max ?? null,
        ...(readRange(values[0] ?? "") ?? { from: null, to: null }),
        ...clear,
        ...offer.setting((from: number | null, to: number | null) => put(name, writeRange(from, to))),
        ...offer.form(name),
      };
    }
    case "toggle":
    case "when": {
      const one = filter.kind === "toggle" ? undefined : counted?.[countName(name)];
      const count =
        filter.kind === "toggle"
          ? counted?.[filter.field] && (listOf(counted, filter.field)?.buckets.find((bucket) => bucket.key === "true")?.count ?? 0)
          : one !== undefined && "count" in one
            ? one.count
            : undefined;
      return { on: values.length > 0, count: count ?? null, ...offer.go(flip(name, filter, "true")) };
    }
    case "tree":
      return { options: branches(listOf(counted, filter.field)?.buckets ?? [], values, (path, count) => option(path, count)), values, ...clear };
    case "custom": {
      const custom = filter as unknown as Custom<unknown>;
      return {
        value: values[0] === undefined ? null : (custom.read(values[0]) ?? null),
        ...clear,
        ...offer.setting((to: unknown) => put(name, to === null || to === undefined ? [] : [custom.write(to)])),
      };
    }
  }
}

type Branch = { path: string; value: string; count: number | null; selected: boolean; children: Branch[] };

/** Paths as a tree. Each path is counted by itself, so a level is not the sum of those under it. */
function branches(buckets: readonly V1.Bucket[], ticked: readonly string[], option: (path: string, count: number | null) => object): Branch[] {
  const roots: Branch[] = [];
  const known = new Map<string, Branch>();
  const add = (path: string, count: number | null): Branch => {
    const had = known.get(path);
    if (had) return had;
    const cut = path.lastIndexOf(LEVEL);
    const branch = { ...option(path, count), path, value: cut < 0 ? path : path.slice(cut + LEVEL.length), children: [] } as unknown as Branch;
    known.set(path, branch);
    // The level above holds at least as many records, so it was counted, unless a limit cut between them.
    (cut < 0 ? roots : add(path.slice(0, cut), null).children).push(branch);
    return branch;
  };
  for (const { key, count } of [...buckets].sort((a, b) => a.key.split(LEVEL).length - b.key.split(LEVEL).length)) add(key, count);
  for (const path of ticked) add(path, null);
  return roots;
}

export function drawActive<F extends Filters, H extends How>(set: FilterSet<F>, params: SearchParams, offer: Offer): ActiveFilter<F, H>[] {
  return Object.entries(set.filters).flatMap(([name, filter]) =>
    (params.filters[name] ?? []).map((value) => ({ filter: name, value, label: labelOf(name, filter, value), ...offer.go(flip(name, filter, value)) })),
  ) as unknown as ActiveFilter<F, H>[];
}

function labelOf(name: string, filter: Filter, value: string): string {
  if (filter.kind === "toggle" || filter.kind === "when") return name;
  if (filter.kind === "custom") return `${name}: ${value}`;
  if (filter.kind !== "range") return value;
  const { from, to } = readRange(value)!;
  return from === null ? `≤ ${to}` : to === null ? `≥ ${from}` : `${from}–${to}`;
}

export function drawHits<D>(schema: Schema, hits: readonly V1.Hit[], from: { queryId: string; group?: string | null | undefined }, first: number): Hit<D>[] {
  return hits.map((hit, i) => {
    const document = hit.document ?? {};
    const position = first + i + 1;
    return {
      id: hit.id,
      document: document as D,
      extra: Object.fromEntries(Object.entries(document).filter(([name]) => name !== schema.id && !Object.hasOwn(schema.fields, name))),
      matched: hit.matched,
      score: hit.score,
      position,
      ref: { id: hit.id, queryId: from.queryId, position, group: from.group ?? null },
      highlight: Object.fromEntries(Object.entries(hit.highlight ?? {}).map(([field, fragments]) => [field, fragments.map(pieces)])),
    };
  });
}

/** A fragment, cut at the marks: text to put on a page as text, with no HTML to trust. */
export function pieces(fragment: string): Piece[] {
  const out: Piece[] = [];
  for (const part of fragment.split(MARK.open)) {
    const [marked, after] = part.includes(MARK.close) ? (part.split(MARK.close) as [string, string]) : [undefined, part];
    if (marked) out.push({ text: marked, match: true });
    if (after) out.push({ text: after, match: false });
  }
  return out;
}

/** Past these the API answers no numbered page: by words, and by meaning. */
const REACH = { words: 10_000, meaning: 1_000 };

export function pageCountOf(reply: V1.SearchReply, size: number): number {
  return Math.max(1, Math.ceil(Math.min(reply.total, REACH[reply.answered.by]) / size));
}

export function stateOf(reply: V1.SearchReply, ticked: boolean): ResultState {
  if (reply.total === 0) return ticked && ((reply.outside_filters ?? 0) > 0 || (reply.counted_over ?? 0) > 0) ? "filtered_out" : "empty";
  const nearest = reply.broadened !== undefined || (reply.answered.by === "meaning" && reply.answered.reason === "words_found_nothing");
  return nearest ? "closest" : "ok";
}

/** Everything a page of results has that does not depend on how changes are offered. */
export function drawResults<D, F extends Filters, H extends How>(
  schema: Schema,
  set: FilterSet<F>,
  params: SearchParams,
  size: number,
  got: { reply: V1.SearchReply | null; error: IntentSearchError | null; group?: string | null; state?: ResultState },
  offer: Offer,
) {
  const { reply, error } = got;
  const ticked = Object.values(params.filters).some((values) => values.length > 0);
  return {
    state: got.state ?? (reply === null ? ("unavailable" as const) : stateOf(reply, ticked)),
    query: params.query,
    hits: reply === null ? [] : drawHits<D>(schema, reply.hits, { queryId: reply.query_id, group: got.group }, (params.page - 1) * size),
    total: reply?.total ?? 0,
    totalIsExact: reply?.total_is_exact ?? true,
    filters: drawFilters<F, H>(set, params, reply, offer),
    activeFilters: drawActive<F, H>(set, params, offer),
    page: params.page,
    pageCount: reply === null ? 1 : pageCountOf(reply, size),
    queryId: reply?.query_id ?? null,
    degraded: reply?.degraded ?? null,
    error,
    reply,
  };
}

/** The links between pages. */
export function drawPages(params: SearchParams, size: number, pageCount: number, url: (then: SearchParams) => string) {
  const rows = rowsOf(params, size);
  const last = params.page + rows / size - 1;
  const to = (page: number) => url({ ...params, page, rows: null });
  const near = [1, pageCount];
  for (let page = params.page - 2; page <= last + 2; page++) if (page > 1 && page < pageCount) near.push(page);
  return {
    prevHref: params.page > 1 ? to(Math.min(params.page - 1, pageCount)) : null,
    nextHref: last < pageCount ? to(last + 1) : null,
    moreHref: last < pageCount && rows + size <= LARGEST_PAGE ? url({ ...params, rows: rows + size }) : null,
    pages: [...new Set(near)].sort((a, b) => a - b).map((page) => ({ page, current: page >= params.page && page <= last, href: to(page) })),
  };
}
