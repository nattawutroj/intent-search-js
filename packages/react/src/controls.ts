"use client";
/**
 * The search box and the filters that cannot be a link, over whatever holds the
 * URL: Next.js's router, or the browser itself.
 */
import type { AnyOf, Bands, Custom, Filters, FilterSet, OneOf, Range, Toggle, Tree, When } from "@intent-search/core";
import { flip, put, readRange, readUrl, writeRange, writeUrl, type SearchParams, type UrlNames } from "@intent-search/core/internal";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export interface MoveOptions {
  /** Milliseconds to wait for another change before searching. */
  debounce?: number | undefined;
  /** `push` adds a step for the back button, `replace` does not. */
  history?: "push" | "replace" | undefined;
  /** Whether to go to the top of the page. It stays where it is unless you say so. */
  scroll?: boolean | undefined;
  /** Where the results are, when it is another page. */
  path?: string | undefined;
}

export interface SearchBox {
  readonly value: string;
  /** What is typed. The results follow once typing stops. */
  setValue(value: string): void;
  /** Search now: Enter, or a suggestion chosen. */
  submit(value?: string): void;
  /** True from the first key until the results for what is typed are there. */
  readonly pending: boolean;
  /** The name of the input, for a form that works before JavaScript has loaded. */
  readonly name: string;
  /** What else the URL holds, to put in that form as hidden inputs. */
  readonly hidden: readonly { readonly name: string; readonly value: string }[];
  /** Where that form goes: `path`, when the results are on another page. */
  readonly action: string | undefined;
}

export interface BoxOptions extends MoveOptions {
  /** The fewest characters to search for while typing. Enter searches for any. */
  minLength?: number | undefined;
  /**
   * Search while somebody types. `false` waits for Enter. It is `true` where the
   * results are on the page, and `false` when `path` is another page, which
   * nobody wants to be taken to at the first letter.
   */
  live?: boolean | undefined;
}

interface Moving {
  /** True until the results show the change. */
  readonly pending: boolean;
  clear(): void;
}
export type ControlOf<F> = F extends AnyOf | Tree
  ? Moving & { readonly values: readonly string[]; toggle(value: string): void; set(values: readonly string[]): void }
  : F extends OneOf
    ? Moving & { readonly value: string | null; set(value: string | null): void }
    : F extends Bands<infer Label>
      ? Moving & { readonly values: readonly Label[]; toggle(label: Label): void; set(labels: readonly Label[]): void }
      : F extends Range
        ? Moving & { readonly from: number | null; readonly to: number | null; set(from: number | null, to: number | null): void }
        : F extends Toggle | When
          ? Moving & { readonly on: boolean; toggle(): void; set(on: boolean): void }
          : F extends Custom<infer V>
            ? Moving & { readonly value: V | null; set(value: V | null): void }
            : never;

/** What holds the URL. */
export interface Driver {
  /** The query string, followed as it changes. */
  useQuery(): string;
  /** `go` is given the URL to go to, made from what the query string is at that moment. */
  useGo(): { go(to: (query: string) => string, how: { history: "push" | "replace"; scroll: boolean }): void; pending: boolean };
  /** The page it is on. */
  usePage(): string | null;
}

/** Another page has a query string of its own, so only what is asked for here goes there. */
const NOTHING_ASKED: SearchParams = { query: "", filters: {}, sort: null, page: 1, rows: null };

export function createControls<F extends Filters>(set: FilterSet<F>, names: UrlNames, driver: Driver) {
  const read = (query: string) => readUrl(new URLSearchParams(query), set, names);

  /** One change after another, each made to the URL as it is by then. */
  function useMove({ debounce = 0, history = "push", scroll = false, path }: MoveOptions) {
    const { go, pending } = driver.useGo();
    const page = driver.usePage();
    const away = path !== undefined && path !== page;
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const [waiting, setWaiting] = useState(false);
    useEffect(() => () => clearTimeout(timer.current), []);
    const move = useCallback(
      (change: (now: SearchParams) => SearchParams, wait = debounce, how = history) => {
        clearTimeout(timer.current);
        const leave = () => {
          setWaiting(false);
          // Another page has a query string of its own, so only the search goes there.
          go((now) => (away ? path + writeUrl(change(NOTHING_ASKED), set, {}, names) : writeUrl(change(read(now)), set, new URLSearchParams(now), names)), { history: how, scroll });
        };
        if (wait <= 0) return leave();
        setWaiting(true);
        timer.current = setTimeout(leave, wait);
      },
      [go, path, away, debounce, history, scroll],
    );
    return { move, pending: pending || waiting, away };
  }

  function useSearchBox({ minLength = 0, live, ...how }: BoxOptions = {}): SearchBox {
    const url = driver.useQuery();
    const query = useMemo(() => read(url).query, [url]);
    const { move, pending, away } = useMove({ debounce: 250, history: "replace", ...how });
    const typing = live ?? !away;
    const [value, show] = useState(query);
    // The back button and a link change the query too, and the box follows them. Not while somebody types.
    const [seen, setSeen] = useState(query);
    if (seen !== query && !pending) {
      setSeen(query);
      // What was typed is what the URL says, but for a space at the end that is about to be another word.
      if (value.trim() !== query) show(query);
    }
    const ask = (text: string) => (now: SearchParams) => ({ ...now, query: text.trim(), page: 1, rows: null });
    const hidden = useMemo(() => {
      if (away) return [];
      const gone = new Set([names.query, names.page, names.rows]);
      return [...new URLSearchParams(url)].filter(([name]) => !gone.has(name)).map(([name, value]) => ({ name, value }));
    }, [url, away]);
    return {
      value,
      pending,
      name: names.query,
      hidden,
      action: away ? how.path : undefined,
      setValue(text) {
        show(text);
        if (typing && (text.trim().length >= minLength || text.trim() === "")) move(ask(text));
      },
      submit(text = value) {
        show(text);
        move(ask(text), 0, "push");
      },
    };
  }

  function useFilter<K extends keyof F & string>(name: K, how: MoveOptions = {}): ControlOf<F[K]> {
    const filter = set.filters[name];
    if (filter === undefined) throw new Error(`there is no filter called "${name}"`);
    const url = driver.useQuery();
    const now = useMemo(() => read(url), [url]);
    const { move, pending } = useMove(how);
    // What was just chosen, shown before the results have it. A slider cannot wait for a server.
    const [chosen, choose] = useState<readonly string[] | null>(null);
    const values = (pending ? chosen : null) ?? now.filters[name] ?? [];
    const to = (next: readonly string[]) => {
      choose(next);
      move(put(name, next));
    };
    const toggle = (value: string) => to(flip(name, filter, value)({ ...now, filters: { [name]: values } }).filters[name] ?? []);
    const shared = { pending, clear: () => to([]) };
    const control = () => {
      switch (filter.kind) {
        case "anyOf":
        case "tree":
        case "bands":
          return { ...shared, values, toggle, set: to };
        case "oneOf":
          return { ...shared, value: values[0] ?? null, set: (value: string | null) => to(value ? [value] : []) };
        case "range":
          return {
            ...shared,
            ...(readRange(values[0] ?? "") ?? { from: null, to: null }),
            set: (from: number | null, end: number | null) => to(writeRange(from, end)),
          };
        case "toggle":
        case "when":
          return { ...shared, on: values.length > 0, toggle: () => toggle("true"), set: (on: boolean) => to(on ? ["true"] : []) };
        case "custom":
          return {
            ...shared,
            value: values[0] === undefined ? null : (filter.read(values[0]) ?? null),
            set: (value: unknown) => to(value === null ? [] : [filter.write(value)]),
          };
      }
    };
    return control() as ControlOf<F[K]>;
  }

  return { useSearchBox, useFilter };
}
