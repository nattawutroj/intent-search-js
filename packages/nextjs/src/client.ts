"use client";
import { createClient, type Client, type ClientOptions, type DocumentOf, type Filters, type FilterSet, type UrlNames } from "@intent-search/core";
import { checkNames, noFilters, URL_NAMES, type Fields, type Schema } from "@intent-search/core/internal";
import { createControls, createSuggest, type BoxOptions, type ControlOf, type Driver, type MoveOptions, type SearchBox, type SuggestOptions, type Suggestions } from "@intent-search/react/internal";
import { usePathname, useRouter, useSearchParams } from "next/navigation.js";
import { useCallback, useTransition } from "react";

export { EventsProvider, sendEvent, type EventsProviderProps } from "./track.js";
export type { BoxOptions, ControlOf, MoveOptions, SearchBox, SuggestOptions, Suggestions };

export interface ControlsOptions<F extends Filters> {
  filters?: FilterSet<F> | undefined;
  /** What the query, the order and the page are called in the URL. The same as on the server. */
  params?: Partial<UrlNames> | undefined;
  /**
   * How the browser calls the API, for suggestions. The key and the address are
   * read from `NEXT_PUBLIC_INTENT_SEARCH_CLIENT_KEY` and
   * `NEXT_PUBLIC_INTENT_SEARCH_URL` unless they are here.
   */
  api?: Partial<ClientOptions> | undefined;
}

export interface SearchControls<D, F extends Filters> {
  /** The input: what is typed at once, and the page a moment after. */
  useSearchBox(options?: BoxOptions): SearchBox;
  /** A filter that needs more than a link, such as a slider. Everything else can be a `<Link href={option.href}>`. */
  useFilter<K extends keyof F & string>(name: K, options?: MoveOptions): ControlOf<F[K]>;
  /** What to offer while somebody types. */
  useSuggest(options: SuggestOptions): Suggestions<D>;
}

/** Next.js's router: each change is a page the server draws. */
const router: Driver = {
  useQuery: () => useSearchParams().toString(),
  usePage: () => usePathname(),
  useGo() {
    const router = useRouter();
    const here = usePathname();
    const [pending, startTransition] = useTransition();
    const go = useCallback<ReturnType<Driver["useGo"]>["go"]>(
      (to, { history, scroll }) => {
        const url = to(window.location.search);
        startTransition(() => router[history](url.startsWith("?") ? here + url : url, { scroll }));
      },
      [router, here],
    );
    return { go, pending };
  },
};

export function createSearchControls<S extends Fields, Id extends string, Row, F extends Filters = {}>(
  schema: Schema<S, Id, Row>,
  options: ControlsOptions<F> = {},
): SearchControls<DocumentOf<Schema<S, Id, Row>>, F> {
  const plain = schema as unknown as Schema;
  const set = options.filters ?? (noFilters(plain) as FilterSet<F>);
  const names = { ...URL_NAMES, ...options.params };
  checkNames(set, names);

  let made: Client | undefined;
  const client = () => {
    if (made) return made;
    // Written out in full: Next.js replaces these where it finds them, name by name.
    const key = options.api?.key ?? process.env.NEXT_PUBLIC_INTENT_SEARCH_CLIENT_KEY;
    if (!key) throw new Error("NEXT_PUBLIC_INTENT_SEARCH_CLIENT_KEY is not set. Create a client key in the console and put it in .env.local");
    return (made = createClient({ retries: 1, longestWait: 1_000, ...options.api, key, url: options.api?.url || process.env.NEXT_PUBLIC_INTENT_SEARCH_URL }));
  };

  return { ...createControls(set, names, router), useSuggest: createSuggest<DocumentOf<Schema<S, Id, Row>>>(plain, client) };
}
