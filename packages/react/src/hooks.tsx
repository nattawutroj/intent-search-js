"use client";
/** Search with no server of your own: the browser asks the API, with a client key. */
import {
  createClient,
  IntentSearchError,
  type ClientOptions,
  type DocumentOf,
  type Filters,
  type FilterSet,
  type GuestKeep,
  type Hit,
  type Person,
  type Results,
  type SearchEvent,
  type SearchOptions,
  type UrlNames,
  type V1,
  type Where,
} from "@intent-search/core";
import {
  asActions,
  checkNames,
  clauseOf,
  clearAll,
  drawHits,
  drawResults,
  LARGEST_PAGE,
  noFilters,
  readUrl,
  rowsOf,
  runSearch,
  sizeOf,
  toSearchAsk,
  URL_NAMES,
  writeUrl,
  type Change,
  type Fields,
  type Got,
  type Schema,
  type SortOf,
} from "@intent-search/core/internal";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createControls, type BoxOptions, type ControlOf, type MoveOptions, type SearchBox } from "./controls.js";
import { createGuest, sendQuietly, type BrowserGuest, type LiveHit } from "./people.js";
import { createSuggest, type SuggestOptions, type Suggestions } from "./suggest.js";

export interface HooksOptions<S extends Fields, F extends Filters> extends Pick<SearchOptions<S>, "size" | "sort" | "mode" | "highlight" | "group" | "preferencesFrom" | "ask"> {
  /** How the API is called. The key is a client key: everybody who opens the page can read it. */
  api: ClientOptions;
  filters?: FilterSet<F> | undefined;
  /** What the query, the order and the page are called in the URL. */
  params?: Partial<UrlNames> | undefined;
  /**
   * How somebody who has not signed in is known the next time: `cookie`,
   * `memory` until the page is loaded again, or `false`. A cookie unless you say
   * otherwise. Telling them, and asking first where the law says so, is yours to do.
   */
  guest?: GuestKeep | BrowserGuest | undefined;
}

export interface ProviderProps<S extends Fields> {
  children?: ReactNode;
  /** Locks every search under this to some of the records. */
  where?: Where<S> | readonly Where<S>[] | undefined;
  /** Your own name for the part of your site this is, such as `shoes`. A person's taste is then read from what they did there. */
  group?: string | undefined;
  /** Beside `group`: `all` reads what they did in every part. */
  preferencesFrom?: "group" | "all" | undefined;
  /**
   * Whoever is signed in, as a token your server made with `POST /v1/user-tokens`.
   * Your own id for them is refused from a page, where anybody could send
   * somebody else's. A guest when this is left out.
   */
  userToken?: string | null | undefined;
  /** The token has run out. The search goes on for nobody in particular until there is another. */
  onUserTokenExpired?: (() => void) | undefined;
  /** `url` keeps the search in the address, so that a link and the back button work. `memory` keeps it here. */
  keep?: "url" | "memory" | undefined;
  /**
   * For an app with a router: the query string as the router has it, and how to
   * go to another. Without them the browser's own history is used.
   */
  location?: string | undefined;
  navigate?: ((url: string, how: { replace: boolean; scroll: boolean }) => void) | undefined;
}

export type LiveResults<D, F extends Filters, S extends Fields> = Omit<Results<D, F, S, "actions">, "state" | "hits"> & {
  readonly hits: readonly LiveHit<D>[];
  /** `loading` until the first answer. After that the last results stay, with `pending`, while new ones come. */
  readonly state: Results<D, F, S, "actions">["state"] | "loading";
  readonly pending: boolean;
  setQuery(query: string): void;
  setSort(sort: SortOf<S> | null): void;
  setPage(page: number): void;
  /** Whether there are results under those shown. */
  readonly hasMore: boolean;
  /** Add the next page under the results that are there. */
  loadMore(): void;
  /** Take off everything that is ticked. */
  clearFilters(): void;
  /** Search again, after an outage or a change to the records. */
  refresh(): void;
};

export interface SimilarOptions<S extends Fields> {
  /** `null` asks for nothing yet. */
  id: string | number | null;
  size?: number | undefined;
  where?: Where<S> | readonly Where<S>[] | undefined;
}

export interface LiveSuggestions<D> extends Suggestions<D> {
  readonly records: readonly LiveHit<D>[];
}

export interface LiveSimilar<D> {
  readonly hits: readonly LiveHit<D>[];
  readonly queryId: string | null;
  readonly pending: boolean;
  readonly error: IntentSearchError | null;
}

export interface SearchHooks<S extends Fields, D, F extends Filters> {
  /** Goes around everything that shows one search. The search is made here, once. */
  SearchProvider(props: ProviderProps<S>): ReactNode;
  /** The results and the filters, and how to change them. */
  useSearch(): LiveResults<D, F, S>;
  /** The input: what is typed at once, and the results a moment after. */
  useSearchBox(options?: BoxOptions): SearchBox;
  /** One filter by itself, shown changed before the results are: a slider. */
  useFilter<K extends keyof F & string>(name: K, options?: MoveOptions): ControlOf<F[K]>;
  useSuggest(options: SuggestOptions): LiveSuggestions<D>;
  /** Records like one record. */
  useSimilar(options: SimilarOptions<S>): LiveSimilar<D>;
  /**
   * What people do that a hit's own `click()` does not say.
   *
   * ```tsx
   * const events = useEvents();
   * <button onClick={() => events.send({ type: "add_to_cart", ...hit.ref, price })}>
   * ```
   */
  useEvents(): { send(events: SearchEvent | readonly SearchEvent[]): void };
}

// -- where the query string is ------------------------------------------------------

const MOVED = "intent-search:moved";
const address = {
  subscribe(changed: () => void) {
    window.addEventListener("popstate", changed);
    window.addEventListener(MOVED, changed);
    return () => {
      window.removeEventListener("popstate", changed);
      window.removeEventListener(MOVED, changed);
    };
  },
  read: () => window.location.search,
};

interface Place {
  readonly query: string;
  go(to: (query: string) => string, how: { history: "push" | "replace"; scroll: boolean }): void;
}

function usePlace({ keep = "url", location, navigate }: ProviderProps<any>): Place {
  // A page drawn on a server has no address yet, and is drawn again with it once in the browser.
  const inUrl = useSyncExternalStore(address.subscribe, address.read, () => "");
  const [held, hold] = useState("");
  const query = location ?? (keep === "url" ? inUrl : held);
  // The latest of it, for a change that was put off while another was made.
  const latest = useRef(query);
  latest.current = query;
  const go = useCallback<Place["go"]>(
    (to, { history, scroll }) => {
      const url = to(latest.current);
      if (navigate !== undefined) return navigate(url, { replace: history === "replace", scroll });
      const mark = url.indexOf("?");
      if (keep === "memory") {
        latest.current = mark < 0 ? "" : url.slice(mark);
        return hold(latest.current);
      }
      window.history[history === "push" ? "pushState" : "replaceState"](window.history.state, "", url);
      latest.current = window.location.search;
      window.dispatchEvent(new Event(MOVED));
      if (scroll) window.scrollTo(0, 0);
    },
    [keep, navigate],
  );
  return { query, go };
}

// -- the hooks ------------------------------------------------------------------------

interface Held extends Place {
  readonly got: Got | null;
  readonly added: readonly V1.Hit[];
  readonly pending: boolean;
  readonly who: Who;
  loadMore(): void;
  refresh(): void;
}

/** Whoever the provider was told of, for what is under it. */
interface Who {
  readonly group: string | null;
  person(): Person | null;
  expired(): void;
}

/**
 * The hooks for one schema and its filters.
 *
 * ```tsx
 * export const { SearchProvider, useSearch, useSearchBox } = createSearchHooks(products, {
 *   api: { key: import.meta.env.VITE_INTENT_SEARCH_CLIENT_KEY },
 *   filters,
 * });
 * ```
 */
export function createSearchHooks<S extends Fields, Id extends string, Row, F extends Filters = {}>(
  schema: Schema<S, Id, Row>,
  options: HooksOptions<S, F>,
): SearchHooks<S, DocumentOf<Schema<S, Id, Row>>, F> {
  type D = DocumentOf<Schema<S, Id, Row>>;
  const plain = schema as unknown as Schema;
  const set = options.filters ?? (noFilters(plain) as FilterSet<F>);
  const names = { ...URL_NAMES, ...options.params };
  checkNames(set, names);
  const client = createClient({ retries: 1, longestWait: 1_000, ...options.api });
  // Finishes though the page is about to change, which a click usually means.
  const reporter = createClient({ ...options.api, request: { ...options.api.request, keepalive: true } });
  const guest = createGuest(options.guest);
  const { size, sort, mode, highlight, group: usualGroup, preferencesFrom: usualFrom, ask } = options;
  const usual: SearchOptions<S> = { size, sort, mode, highlight, group: usualGroup, preferencesFrom: usualFrom, ask };
  const rows = sizeOf(usual);
  const read = (query: string) => readUrl(new URLSearchParams(query), set, names);

  const Context = createContext<Held | null>(null);
  const useHeld = () => {
    const held = useContext(Context);
    if (held === null) throw new Error("this is used outside of <SearchProvider>; put one around the part of the page that searches");
    return held;
  };

  function SearchProvider(props: ProviderProps<S>): ReactNode {
    const { children, where, group = usualGroup, preferencesFrom = usualFrom, userToken = null, onUserTokenExpired } = props;
    const { query, go } = usePlace(props);
    const [got, setGot] = useState<(Got & { readonly to: string }) | null>(null);
    const [added, setAdded] = useState<readonly V1.Hit[]>([]);
    const [busy, setBusy] = useState(true);
    const [again, setAgain] = useState(0);
    const params = useMemo(() => read(query), [query]);
    const search = useMemo<SearchOptions<S>>(() => ({ ...usual, where, group, preferencesFrom }), [JSON.stringify(where), group, preferencesFrom]);
    const [ranOut, setRanOut] = useState<string | null>(null);
    const tell = useRef(onUserTokenExpired);
    tell.current = onUserTokenExpired;
    const token = userToken === ranOut ? null : userToken;
    const who = useMemo<Who>(
      () => ({
        group: group ?? null,
        // Somebody whose token ran out is still signed in, so they are nobody until there is another, and not a guest.
        person: () => (token !== null ? { userToken: token } : userToken !== null ? null : guest()),
        expired() {
          setRanOut(token);
          tell.current?.();
        },
      }),
      [group, token, userToken],
    );
    // How many results are there already, so that a URL that only says "more" is not searched for again.
    const shown = useRef(0);
    const rest = JSON.stringify([toSearchAsk({ ...params, rows: null }, set, search), token, again]);
    const asked = useRef("");
    const more = useRef<AbortController | null>(null);

    useEffect(() => {
      if (asked.current === rest && shown.current >= rowsOf(params, rows)) return;
      asked.current = "";
      const stop = new AbortController();
      more.current?.abort();
      setBusy(true);
      runSearch(client, set, params, search, { signal: stop.signal, person: who.person() }).then(
        (next) => {
          asked.current = rest;
          shown.current = next.reply?.hits.length ?? 0;
          setGot({ ...next, to: rest });
          setAdded([]);
          setBusy(false);
        },
        (error: unknown) => {
          if (stop.signal.aborted) return;
          // Searched again at once, because the token is part of what is asked.
          if (token !== null && error instanceof IntentSearchError && error.code === "user_token_expired") return who.expired();
          // A wrong key or a field that is not there: for whoever builds the page, so it is said where they look.
          console.error(error);
          setGot({ to: rest, reply: null, error: error instanceof IntentSearchError ? error : new IntentSearchError(String(error), { status: 0, code: "network", cause: error }) });
          setAdded([]);
          setBusy(false);
        },
      );
      return () => stop.abort();
    }, [rest, params.rows, search, who]);

    const loadMore = useCallback(() => {
      if (more.current !== null && !more.current.signal.aborted) return;
      const stop = (more.current = new AbortController());
      const from = (params.page - 1) * rows + shown.current;
      setBusy(true);
      client
        .call("POST /v1/search", { ...toSearchAsk({ ...params, rows: null }, set, search, who.person()), counts: false, from, size: rows }, { signal: stop.signal })
        .then((reply) => {
          shown.current += reply.hits.length;
          setAdded((now) => [...now, ...reply.hits]);
          // In the address as well, so that coming back shows as many. Not a step for the back button.
          const total = Math.min(shown.current, LARGEST_PAGE);
          go((now) => writeUrl({ ...read(now), rows: total > rows ? total : null }, set, new URLSearchParams(now), names), { history: "replace", scroll: false });
        })
        .catch((error: unknown) => {
          if (!stop.signal.aborted) console.error(error);
        })
        .finally(() => {
          if (stop.signal.aborted) return;
          more.current = null;
          setBusy(false);
        });
    }, [params, search, go, who]);

    const refresh = useCallback(() => setAgain((n) => n + 1), []);
    // From the render that has the change, not from the effect after it: until then the old results would pass for the new.
    const pending = busy || got?.to !== rest;
    const held = useMemo(() => ({ query, go, got, added, pending, who, loadMore, refresh }), [query, go, got, added, pending, who, loadMore, refresh]);
    return <Context.Provider value={held}>{children}</Context.Provider>;
  }

  /** Outside of a provider, whoever is on the page is a guest. */
  const alone: Who = { group: usualGroup ?? null, person: guest, expired() {} };
  const useWho = () => useContext(Context)?.who ?? alone;
  const clickable = (hits: readonly Hit<D>[], who: Who): LiveHit<D>[] =>
    hits.map((hit) => ({ ...hit, click: () => sendQuietly(reporter, { type: "click", ...hit.ref }, who.person(), who.expired) }));

  function useEvents() {
    const who = useWho();
    return useMemo(() => ({ send: (events: SearchEvent | readonly SearchEvent[]) => sendQuietly(reporter, events, who.person(), who.expired) }), [who]);
  }

  function useSearch(): LiveResults<D, F, S> {
    const { query, go, got, added, pending, who, loadMore, refresh } = useHeld();
    return useMemo(() => {
      const params = read(query);
      const make = (change: Change) => go((now) => writeUrl(change(read(now)), set, new URLSearchParams(now), names), { history: "push", scroll: false });
      const reply = got?.reply ?? null;
      const drawn = drawResults<D, F, "actions">(plain, set, params, rows, got ?? { reply: null, error: null }, asActions(make));
      const under = reply === null ? [] : drawHits<D>(plain, added, { queryId: reply.query_id, group: got?.group }, (params.page - 1) * rows + drawn.hits.length);
      const hits = clickable([...drawn.hits, ...under], who);
      return {
        ...drawn,
        state: got === null ? "loading" : drawn.state,
        hits,
        sort: params.sort as SortOf<S> | null,
        pending,
        setQuery: (text) => make((now) => ({ ...now, query: text.trim(), page: 1, rows: null })),
        setSort: (order) => make((now) => ({ ...now, sort: order, page: 1, rows: null })),
        setPage: (page) => make((now) => ({ ...now, page: Math.max(1, Math.floor(page)), rows: null })),
        hasMore: reply !== null && (params.page - 1) * rows + hits.length < Math.min(drawn.total, drawn.pageCount * rows),
        loadMore,
        clearFilters: () => make(clearAll),
        refresh,
      };
    }, [query, go, got, added, pending, who, loadMore, refresh]);
  }

  const { useSearchBox, useFilter } = createControls(set, names, {
    useQuery: () => useHeld().query,
    usePage: () => (typeof window === "undefined" ? null : window.location.pathname),
    useGo: () => {
      const { go, pending } = useHeld();
      return { go, pending };
    },
  });

  const suggest = createSuggest<D>(plain, () => client);
  function useSuggest(options: SuggestOptions): LiveSuggestions<D> {
    const shown = suggest(options);
    const who = useWho();
    return useMemo(() => ({ ...shown, records: clickable(shown.records, who) }), [shown, who]);
  }

  function useSimilar({ id, size: many, where }: SimilarOptions<S>): LiveSimilar<D> {
    const who = useWho();
    const clauses = where === undefined ? undefined : JSON.stringify(([where].flat() as Where<Fields>[]).map(clauseOf));
    const [like, setLike] = useState<Omit<LiveSimilar<D>, "hits"> & { hits: readonly Hit<D>[] }>({ hits: [], queryId: null, pending: id !== null, error: null });
    useEffect(() => {
      if (id === null) return setLike({ hits: [], queryId: null, pending: false, error: null });
      const stop = new AbortController();
      setLike((now) => ({ ...now, pending: true }));
      client
        .call("POST /v1/similar", { id, ...(many === undefined ? {} : { size: many }), ...(clauses === undefined ? {} : { where: JSON.parse(clauses) as V1.Clause[] }) }, { signal: stop.signal })
        .then(
          (reply) => setLike({ hits: drawHits<D>(plain, reply.hits, { queryId: reply.query_id }, 0), queryId: reply.query_id, pending: false, error: null }),
          (error: unknown) => {
            if (stop.signal.aborted) return;
            if (!(error instanceof IntentSearchError)) throw error;
            if (!error.temporary && error.code !== "record_not_found") console.error(error);
            setLike({ hits: [], queryId: null, pending: false, error });
          },
        );
      return () => stop.abort();
    }, [id, many, clauses]);
    return useMemo(() => ({ ...like, hits: clickable(like.hits.map((hit) => ({ ...hit, ref: { ...hit.ref, group: who.group } })), who) }), [like, who]);
  }

  return { SearchProvider, useSearch, useSearchBox, useFilter, useSuggest, useSimilar, useEvents };
}
