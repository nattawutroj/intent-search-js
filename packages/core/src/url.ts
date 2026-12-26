/** What somebody asked for, and the URL that says it. */
import type { Filter, FilterSet, Filters } from "./filters.js";
import type { Fields, Schema } from "./schema.js";

/** The query, what is ticked, the order and the place in the results. */
export interface SearchParams {
  readonly query: string;
  /** By filter, as the URL writes each value. */
  readonly filters: { readonly [name: string]: readonly string[] };
  readonly sort: string | null;
  /** Counted from 1. */
  readonly page: number;
  /** How many results are shown, when "load more" has asked for more than one page of them. */
  readonly rows: number | null;
}

/** What each part is called in the URL. */
export interface UrlNames {
  query: string;
  sort: string;
  page: string;
  rows: string;
}

export const URL_NAMES: UrlNames = { query: "q", sort: "sort", page: "page", rows: "rows" };

/** The query string, however the framework hands it over. */
export type QueryString = URLSearchParams | { readonly [name: string]: string | readonly string[] | undefined };

/** Anybody can write a URL, so what one may ask for has a limit. */
const LONGEST_QUERY = 500;
const LONGEST_VALUE = 500;
const MOST_VALUES = 100;
const LAST_PAGE = 10_000;

export function allOf(params: QueryString, name: string): string[] {
  if (params instanceof URLSearchParams) return params.getAll(name);
  const value = Object.hasOwn(params, name) ? (params as { [name: string]: string | readonly string[] | undefined })[name] : undefined;
  return value === undefined ? [] : typeof value === "string" ? [value] : [...value];
}

/** Read a URL. What does not fit the filters or the schema is left out: a stale link still opens. */
export function readUrl(params: QueryString, set: FilterSet, names: UrlNames = URL_NAMES): SearchParams {
  const filters: { [name: string]: readonly string[] } = {};
  for (const [name, filter] of Object.entries(set.filters)) {
    const values = kept(filter, [...allOf(params, name), ...(filter.kind === "range" ? typedRange(params, name) : [])].slice(0, MOST_VALUES));
    if (values.length > 0) filters[name] = values;
  }
  const sort = allOf(params, names.sort)[0];
  return {
    query: (allOf(params, names.query)[0] ?? "").slice(0, LONGEST_QUERY),
    filters,
    sort: sort !== undefined && sortable(set.schema, sort) ? sort : null,
    page: Math.min(whole(allOf(params, names.page)[0]) ?? 1, LAST_PAGE),
    rows: whole(allOf(params, names.rows)[0]),
  };
}

/** The values of one filter that it takes, each once. */
export function kept(filter: Filter, values: readonly string[]): string[] {
  const fit = [...new Set(values)].filter((value) => {
    if (value === "" || value.length > LONGEST_VALUE) return false;
    switch (filter.kind) {
      case "bands":
        return Object.hasOwn(filter.bands, value);
      case "range":
        return readRange(value) !== null;
      case "toggle":
      case "when":
        return value === "true";
      case "custom":
        return filter.read(value) !== undefined;
      default:
        return true;
    }
  });
  const many = filter.kind === "anyOf" || filter.kind === "bands" || (filter.kind === "tree" && filter.multiple === true);
  return many ? fit : fit.slice(0, 1);
}

export function sortable(schema: Schema, sort: string): boolean {
  const name = sort.startsWith("-") ? sort.slice(1) : sort;
  const field = Object.hasOwn(schema.fields, name) ? (schema.fields as Fields)[name] : undefined;
  return field !== undefined && "sort" in field && field.sort === true;
}

function whole(text: string | undefined): number | null {
  const number = Number(text);
  return text !== undefined && Number.isSafeInteger(number) && number >= 1 ? number : null;
}

/**
 * The URL's query string for a search, from `?` on. Whatever else the page keeps
 * in its URL stays.
 */
export function writeUrl(search: SearchParams, set: FilterSet, rest: QueryString = {}, names: UrlNames = URL_NAMES): string {
  const out = new URLSearchParams();
  const inputs = Object.entries(set.filters).flatMap(([name, filter]) => (filter.kind === "range" ? Object.values(rangeInputs(name)) : []));
  const ours = new Set<string>([...Object.keys(set.filters), ...inputs, names.query, names.sort, names.page, names.rows]);
  const others = rest instanceof URLSearchParams ? [...new Set(rest.keys())] : Object.keys(rest);
  if (search.query !== "") out.set(names.query, search.query);
  for (const name of Object.keys(set.filters)) for (const value of search.filters[name] ?? []) out.append(name, value);
  if (search.sort !== null) out.set(names.sort, search.sort);
  if (search.page > 1) out.set(names.page, String(search.page));
  if (search.rows !== null) out.set(names.rows, String(search.rows));
  for (const name of others) if (!ours.has(name)) for (const value of allOf(rest, name)) out.append(name, value);
  return `?${out}`;
}

/** A filter called what the URL calls the page number would be read as both. */
export function checkNames(set: FilterSet<Filters>, names: UrlNames): void {
  const taken = new Set(Object.values(names));
  if (taken.size < 4) throw new Error("two parts of the URL have the same name");
  for (const name of Object.keys(set.filters)) {
    if (taken.has(name)) throw new Error(`a filter is called "${name}", which the URL uses already; rename the filter, or that part in "url"`);
  }
}

// -- one filter's values -------------------------------------------------------

const NUMBER = String.raw`-?\d+(?:\.\d+)?`;
const RANGE = new RegExp(`^(\\*|${NUMBER})-(\\*|${NUMBER})$`);

/** `15-40`, `*-40` or `15-*`: both ends included. */
export function readRange(text: string): { from: number | null; to: number | null } | null {
  const read = RANGE.exec(text);
  if (read === null) return null;
  const from = read[1] === "*" ? null : Number(read[1]);
  const to = read[2] === "*" ? null : Number(read[2]);
  if ((from === null && to === null) || (from !== null && to !== null && from > to)) return null;
  return { from, to };
}

/** The two inputs of a form with no JavaScript, whose browser writes each into the URL by itself. */
export const rangeInputs = (name: string) => ({ from: `${name}.from`, to: `${name}.to` });

function typedRange(params: QueryString, name: string): string[] {
  const inputs = rangeInputs(name);
  const [from, to] = [inputs.from, inputs.to].map((input) => {
    const text = allOf(params, input)[0]?.trim();
    return text !== undefined && new RegExp(`^${NUMBER}$`).test(text) ? Number(text) : null;
  }) as [number | null, number | null];
  // Somebody who types them the wrong way round means the same.
  return from !== null && to !== null && from > to ? writeRange(to, from) : writeRange(from, to);
}

export function writeRange(from: number | null, to: number | null): string[] {
  return from === null && to === null ? [] : [`${from ?? "*"}-${to ?? "*"}`];
}
