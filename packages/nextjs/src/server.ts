import "server-only";
import { cookies, headers } from "next/headers.js";
import { createClient, createEvents, createRecords, type Client, type ClientOptions, type DocumentOf, type Events, type Filters, type FilterSet, type GuestKeep, type GuestOptions, type Hit, type IntentSearchError, type Joined, type QueryString, type RecordOf, type Records, type Results, type SearchOptions, type UrlNames, type V1, type Where } from "@intent-search/core";
import {
  asLinks,
  checkNames,
  clearAll,
  clauseOf,
  drawHits,
  drawPages,
  drawResults,
  guestRule,
  isGuestId,
  isSecure,
  newId,
  noFilters,
  readUrl,
  receiveEvents,
  runSearch,
  sizeOf,
  URL_NAMES,
  writeUrl,
  type Fields,
  type Person,
  type ReceiveOptions,
  type Schema,
  type SearchParams,
  type SortOf,
} from "@intent-search/core/internal";

export interface ServerOptions<S extends Fields, F extends Filters> extends Pick<SearchOptions<S>, "size" | "sort" | "mode" | "highlight" | "group" | "preferencesFrom" | "ask"> {
  /** The filters every page has unless it names others. */
  filters?: FilterSet<F> | undefined;
  /** What the query, the order and the page are called in the URL. */
  params?: Partial<UrlNames> | undefined;
  /**
   * How the API is called. The key and the address are read from
   * `INTENT_SEARCH_SERVICE_KEY` and `INTENT_SEARCH_URL` unless they are here.
   */
  api?: Partial<ClientOptions> | undefined;
  /**
   * Your own id for whoever is signed in, and nothing for a guest. Asked on
   * every search and event, so that both are about the person your session says.
   *
   * ```ts
   * customId: async () => (await auth())?.user?.id,
   * ```
   */
  customId?: (() => CustomId | Promise<CustomId>) | undefined;
  /**
   * How somebody who has not signed in is known the next time: `cookie`,
   * `memory` until the page is loaded again, or `false`. A cookie unless you say
   * otherwise. Telling them, and asking first where the law says so, is yours to do.
   */
  guest?: GuestKeep | GuestOptions | undefined;
}

type CustomId = string | number | null | undefined;

export interface PageOptions<S extends Fields, F extends Filters> extends SearchOptions<S> {
  /** `false` searches for nobody in particular, and reads no cookie, which a page that is built once and cached needs. */
  personal?: boolean | undefined;
  /** Other filters for this page. */
  filters?: FilterSet<F> | undefined;
  /** Where the links go. The page they are on, unless you say otherwise. */
  path?: string | undefined;
  signal?: AbortSignal | undefined;
}

export interface SimilarOptions<S extends Fields> {
  id: string | number;
  /** How many. 10 unless you say otherwise. */
  size?: number | undefined;
  where?: Where<S> | readonly Where<S>[] | undefined;
  /** Text fields to read likeness from, when there is no meaning to compare. */
  fields?: readonly (keyof S & string)[] | undefined;
  /** The part of your site they are shown in, for the events that follow. */
  group?: string | undefined;
  signal?: AbortSignal | undefined;
}

export interface Similar<D> {
  /** `empty` too when the record is not in the dataset. */
  readonly state: "ok" | "empty" | "unavailable";
  readonly hits: readonly Hit<D>[];
  readonly queryId: string | null;
  readonly error: IntentSearchError | null;
  readonly reply: V1.SimilarReply | null;
}

export interface ServerEvents extends Pick<Events, "send"> {
  /**
   * Tell the API what somebody did. In a request, an event that does not say who
   * it is about is about whoever made the request. An outage does not throw:
   * `error` says so.
   *
   * ```ts
   * await events.send(order.lines.map((line) => ({
   *   type: "purchase", id: line.sku, eventId: `${order.id}-${line.id}`, price: line.price,
   * })));
   * ```
   */
  send: Events["send"];
  /**
   * Takes the events your pages send. In `app/api/intent-search/route.ts`:
   *
   * ```ts
   * export const POST = events.handler();
   * ```
   */
  handler(options?: ReceiveOptions): (request: Request) => Promise<Response>;
  /**
   * The guest who made this request, when a cookie says so. Keep it with an order
   * that is confirmed later, where there is no request of theirs to read.
   */
  guestId(): Promise<string | null>;
  /**
   * Somebody signed in: what they did as a guest becomes theirs. Call it once, in
   * the server action or the route that signs them in. It cannot be undone, and
   * on a device several people use the guest may have been somebody else.
   *
   * @param customId Your id for them. What `customId` answers, when left out.
   */
  join(customId?: string | number): Promise<Joined>;
}

export interface ServerSearch<S extends Fields, D, F extends Filters, Rec> {
  /**
   * Search with what the page's URL asks for.
   *
   * ```tsx
   * export default async function Page({ searchParams }: PageProps<"/shop">) {
   *   const { hits, filters } = await search(searchParams);
   * ```
   */
  search<P extends Filters = F>(searchParams: QueryString | Promise<QueryString>, options?: PageOptions<S, P>): Promise<Results<D, P, S, "links">>;
  /** Records like one record. */
  similar(options: SimilarOptions<S>): Promise<Similar<D>>;
  /** Add, replace and remove records at the moment your database changes. */
  readonly records: Records<Rec, D>;
  /** What people did: clicks from your pages, orders from your server. */
  readonly events: ServerEvents;
  /** The API itself, for anything the SDK has no word for. */
  client(): Client;
}

export function createServerSearch<S extends Fields, Id extends string, Row, F extends Filters = {}>(
  schema: Schema<S, Id, Row>,
  options: ServerOptions<S, F> = {},
): ServerSearch<S, DocumentOf<Schema<S, Id, Row>>, F, RecordOf<Schema<S, Id, Row>>> {
  type D = DocumentOf<Schema<S, Id, Row>>;
  const plain = schema as unknown as Schema;
  const names = { ...URL_NAMES, ...options.params };
  const usual = (options.filters ?? noFilters(plain)) as FilterSet<Filters>;
  checkNames(usual, names);

  // Made at the first search and not before, so that a build with no key in its environment still builds.
  let made: Client | undefined;
  const client = () =>
    (made ??= createClient({
      timeout: 5_000,
      retries: 1,
      longestWait: 1_000,
      ...options.api,
      key: options.api?.key ?? needed("INTENT_SEARCH_SERVICE_KEY"),
      // Not `??`: a line in .env.local with nothing after its `=` is an empty text, and no address.
      url: options.api?.url || process.env.INTENT_SEARCH_URL || process.env.NEXT_PUBLIC_INTENT_SEARCH_URL,
    }));

  const guest = guestRule(options.guest);
  const signedIn = async (): Promise<string | null> => {
    const id = await options.customId?.();
    return id === undefined || id === null || id === "" ? null : String(id);
  };
  const guestId = async (): Promise<string | null> => {
    if ((await guest.keep()) !== "cookie") return null;
    const id = (await ofRequest(cookies))?.get(guest.name)?.value;
    return isGuestId(id) ? id : null;
  };
  const visitor = async (): Promise<Person | null> => {
    const customId = await signedIn();
    if (customId !== null) return { customId };
    const id = await guestId();
    return id === null ? null : { guestId: id };
  };
  /**
   * Whoever a server action or a route is about. A guest who has done nothing
   * yet is made here, and the cookie of one who has lasts from now again: the
   * same as in the route that takes the pages' events.
   */
  const doer = async (): Promise<Person | null> => {
    const known = await visitor();
    if ((known !== null && !("guestId" in known)) || (await guest.keep()) !== "cookie") return known;
    const asked = await ofRequest(headers);
    // A browser says where a request came from. A payment company's webhook does not, and is nobody's visit.
    if (asked === null || !asked.has("sec-fetch-site")) return known;
    const id = known === null ? newId() : known.guestId;
    try {
      (await cookies()).set({
        name: guest.name,
        value: id,
        path: "/",
        maxAge: Math.round(guest.days * 86_400),
        sameSite: "lax",
        httpOnly: true,
        secure: isSecure(asked),
        ...(guest.domain === undefined ? {} : { domain: guest.domain }),
      });
    } catch {
      // A page that is being drawn cannot set one, and an id that is lost at once is nobody.
      return known;
    }
    return { guestId: id };
  };
  const events = createEvents(client, doer);

  /**
   * Every search of the site arrives with one key from one machine. This tells
   * the API which are one visitor's, so that somebody with a hundred tabs open
   * uses up their own share of the key's rate and not everybody's. Hashed with
   * the key: it has to be told apart, and nobody has to know who it is.
   */
  const share = async (person: Person | null): Promise<{ [name: string]: string }> => {
    const who = person === null ? addressOf(await ofRequest(headers)) : Object.values(person)[0];
    if (who === undefined) return {};
    const key = options.api?.key ?? process.env.INTENT_SEARCH_SERVICE_KEY;
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${key}:${who}`));
    return { "x-end-user": [...new Uint8Array(hash, 0, 16)].map((byte) => byte.toString(16).padStart(2, "0")).join("") };
  };

  return {
    client,
    records: createRecords(schema, client),
    events: {
      send: events.send,
      guestId,
      handler: (how) => async (request) => receiveEvents(request, client(), await signedIn(), guest, how),
      async join(customId) {
        const to = customId ?? (await signedIn());
        if (to === null) throw new Error("join() needs to know who signed in: pass their id, or answer it from `customId`");
        const from = await guestId();
        if (from === null) return { joined: 0, error: null };
        const done = await events.join(to, from);
        if (done.error !== null) return done;
        try {
          // The next guest on this device is another one.
          (await cookies()).delete({ name: guest.name, ...(guest.domain === undefined ? {} : { domain: guest.domain }) });
        } catch {
          // A page that is being drawn cannot take a cookie away. The guest's history has moved either way.
        }
        return done;
      },
    },
    async search<P extends Filters = F>(searchParams: QueryString | Promise<QueryString>, page: PageOptions<S, P> = {}) {
      const { filters, path = "", signal, personal = true, ...asked } = page;
      const set = (filters ?? usual) as FilterSet<P>;
      if (filters !== undefined) checkNames(filters, names);
      const { size, sort, mode, highlight, group, preferencesFrom, ask } = options;
      const search: SearchOptions<S> = { size, sort, mode, highlight, group, preferencesFrom, ...given(asked), ask: { ...ask, ...asked.ask } };
      const [query, person] = await Promise.all([searchParams, personal ? visitor() : null]);
      const params = readUrl(query, set, names);
      const rows = sizeOf(search);
      const url = (then: SearchParams) => path + writeUrl(then, set, query, names);
      const got = await runSearch(client(), set, params, search, { signal, person, headers: personal ? await share(person) : {} });
      const drawn = drawResults<D, P, "links">(plain, set, params, rows, got, asLinks(params, url));
      return {
        ...drawn,
        ...drawPages(params, rows, drawn.pageCount, url),
        sort: params.sort as SortOf<S> | null,
        clearHref: url(clearAll(params)),
        sortHref: (order: SortOf<S> | null) => url({ ...params, sort: order, page: 1, rows: null }),
      } as Results<D, P, S, "links">;
    },
    async similar({ id, size, where, fields, group = options.group, signal }) {
      try {
        // Not said to be one visitor's, as a search is: asking who it is would keep a product page from being built ahead.
        const reply = await client().call(
          "POST /v1/similar",
          {
            id,
            ...(size === undefined ? {} : { size }),
            ...(where === undefined ? {} : { where: ([where].flat() as Where<Fields>[]).map(clauseOf) }),
            ...(fields === undefined ? {} : { fields: [...fields] }),
          },
          { signal },
        );
        const hits = drawHits<D>(plain, reply.hits, { queryId: reply.query_id, group }, 0);
        return { state: hits.length > 0 ? "ok" : "empty", hits, queryId: reply.query_id, error: null, reply };
      } catch (thrown) {
        const error = thrown as IntentSearchError;
        // A product page outlives its record by the time between two syncs.
        if (error.code === "record_not_found") return { state: "empty", hits: [], queryId: null, error: null, reply: null };
        if (error.temporary === true) return { state: "unavailable", hits: [], queryId: null, error, reply: null };
        throw thrown;
      }
    },
  };
}

/** The visitor's address, as the proxy in front of the app says it. */
const addressOf = (all: Headers | null): string | undefined => all?.get("x-forwarded-for")?.split(",")[0]?.trim() || (all?.get("x-real-ip") ?? undefined);

/** The request's cookies or headers, or `null` in a script or a test, where there is no request. */
async function ofRequest<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    // Everything else it throws is how Next.js stops drawing a page ahead of its request, and has to reach it.
    if (error instanceof Error && error.message.includes("outside a request scope")) return null;
    throw error;
  }
}

function needed(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Create a service key in the console and put it in .env.local`);
  return value;
}

/** Without the keys that were passed as `undefined`, which would otherwise hide the usual value. */
function given<T extends object>(options: T): Partial<T> {
  return Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined)) as Partial<T>;
}
