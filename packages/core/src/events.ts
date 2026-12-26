/**
 * What people did with the records: opened one, put it in the cart, bought it.
 *
 * Two things come of it. The console shows what each search led to, and a
 * person's results are ordered by what they liked.
 */
import type { V1 } from "./api.js";
import { IntentSearchError, type Client } from "./client.js";
import { isGuestId, newId } from "./guest.js";

/** `convert` is any success of your own, such as a booking. There are no other types. */
export type EventType = V1.EventType;

/** Which result it was: what an event needs of a hit, and small enough to hand to a button. */
export interface HitRef {
  readonly id: string;
  readonly queryId: string | null;
  /** Where it stood in the results, counted from 1. */
  readonly position: number | null;
  readonly group: string | null;
}

interface AboutRecord {
  /** The record's id. */
  id: string | number;
  /** The search that led here. Without it, an event that is not a click takes it from this person's own click on the record. */
  queryId?: string | null | undefined;
  position?: number | null | undefined;
  /** Your own name for the part of your site it happened in. */
  group?: string | null | undefined;
  /** When it happened. Now, unless you say otherwise. */
  at?: Date | string | undefined;
}

interface Sale {
  /** What one cost. */
  price?: number | undefined;
  quantity?: number | undefined;
  /** Three letters: `USD`. */
  currency?: string | undefined;
}

interface Named {
  /** Your own id for this event. One sent again is kept once. */
  eventId?: string | undefined;
}

/**
 * One thing somebody did. `...hit.ref` fills in the record and its search.
 *
 * A purchase needs an `eventId` made from your order, such as
 * `${order.id}-${line.id}`: an order's page that is loaded again, or a webhook
 * that is called twice, would otherwise sell it twice.
 */
export type SearchEvent =
  | (AboutRecord & Named & { type: "click"; price?: never; quantity?: never; currency?: never })
  | (AboutRecord & Named & Sale & { type: "add_to_cart" | "convert" })
  | (AboutRecord & Sale & { type: "purchase"; eventId: string });

/** Who did it, or who is searching: by your own id, as a guest, or by a token your server made. */
export type Person = { readonly customId: string } | { readonly guestId: string } | { readonly userToken: string };

/** On a server, an event may say who it is about. A page may not: its request says that. */
export type ServerEvent = SearchEvent & {
  /** Your own id for a person: never an email address, or anything else that says who they are. */
  customId?: string | number | null | undefined;
  /** A guest, by what `guestId()` gave you when they ordered. */
  guestId?: string | null | undefined;
};

export interface EventsReport {
  readonly received: number;
  /** Kept now, for the first time. */
  readonly stored: number;
  /** Counted for a search they did not name, by the same person's click on the record. */
  readonly matched: number;
  /** Records the dataset does not have. Usually another of the product's ids was sent. */
  readonly unknown: readonly string[];
  /** Why some did not arrive: an outage, or the month's quota. Send the same ones again later. `null` when all did. */
  readonly error: IntentSearchError | null;
}

export function asPerson(person: Person | null): { user_id?: string; anonymous_id?: string; user_token?: string } {
  if (person === null) return {};
  if ("customId" in person) return { user_id: person.customId };
  return "guestId" in person ? { anonymous_id: person.guestId } : { user_token: person.userToken };
}

export function toApiEvent(event: SearchEvent, person: Person | null): V1.Event {
  if (event.type === "purchase" && !event.eventId) {
    throw new Error('a purchase needs an "eventId" made from your order, so that one sent twice is counted once');
  }
  const { type, id, queryId, position, group, at, price, quantity, currency } = event;
  return {
    event_id: event.eventId ?? newId(),
    type,
    document_id: String(id),
    ...(queryId ? { query_id: queryId } : {}),
    ...(position ? { position } : {}),
    ...(group ? { group } : {}),
    ...(at === undefined ? {} : { at: at instanceof Date ? at.toISOString() : at }),
    ...(price === undefined ? {} : { price }),
    ...(quantity === undefined ? {} : { quantity }),
    ...(currency === undefined ? {} : { currency }),
    ...asPerson(person),
  };
}

/** The most one request takes. */
const MOST = 1_000;

/**
 * An outage is told and not thrown, as a search's is: this runs where somebody
 * signs in or pays, and neither may fail because a count did. A wrong key or an
 * event the API does not take still throws.
 */
export async function sendEvents(client: Client, events: readonly V1.Event[]): Promise<EventsReport> {
  const report = { received: 0, stored: 0, matched: 0, unknown: [] as string[] };
  for (let at = 0; at < events.length; at += MOST) {
    const { reply, error } = await orOutage(client.call("POST /v1/events", { events: events.slice(at, at + MOST) }));
    if (reply === null) return { ...report, error };
    report.received += reply.received;
    report.stored += reply.stored;
    report.matched += reply.matched ?? 0;
    report.unknown.push(...(reply.unknown_documents ?? []));
  }
  return { ...report, error: null };
}

async function orOutage<T>(call: Promise<T>): Promise<{ reply: T; error: null } | { reply: null; error: IntentSearchError }> {
  try {
    return { reply: await call, error: null };
  } catch (error) {
    if (error instanceof IntentSearchError && error.temporary) return { reply: null, error };
    throw error;
  }
}

export interface Joined {
  /** How many events moved. */
  readonly joined: number;
  /** An outage, when nothing moved because of one. The guest is still a guest, so joining later works. */
  readonly error: IntentSearchError | null;
}

export interface Events {
  /**
   * Tell the API what somebody did. Send orders from where they are confirmed.
   * An outage does not throw: `error` says so.
   */
  send(events: ServerEvent | readonly ServerEvent[]): Promise<EventsReport>;
  /**
   * A guest signed in, and is this person: what they did becomes theirs. Safe to
   * repeat, and not to undo. On a device several people use, the guest may have
   * been somebody else.
   */
  join(customId: string | number, guestId: string): Promise<Joined>;
}

/**
 * Events from a server of yours.
 *
 * ```ts
 * const events = createEvents(createClient({ key: process.env.INTENT_SEARCH_SERVICE_KEY! }));
 * await events.send(order.lines.map((line) => ({
 *   type: "purchase", id: line.sku, eventId: `${order.id}-${line.id}`, customId: order.customerId, price: line.price,
 * })));
 * ```
 */
export function createEvents(
  client: Client | (() => Client),
  /** Who an event is about when it does not say. Nobody, unless you say otherwise. */
  usual: () => Person | null | Promise<Person | null> = () => null,
): Events {
  const at = typeof client === "function" ? client : () => client;
  return {
    async send(events) {
      const all = [events].flat() as ServerEvent[];
      const other = all.some((event) => event.customId === undefined && event.guestId === undefined) ? await usual() : null;
      return sendEvents(at(), all.map((event) => toApiEvent(event, personOf(event, other))));
    },
    async join(customId, guestId) {
      const { reply, error } = await orOutage(at().call("POST /v1/users/:id/join", { anonymous_id: guestId }, { path: { id: customId } }));
      return { joined: reply?.joined ?? 0, error };
    },
  };
}

function personOf({ customId, guestId }: ServerEvent, usual: Person | null): Person | null {
  if (customId === undefined && guestId === undefined) return usual;
  if (customId !== undefined && customId !== null && customId !== "") return { customId: String(customId) };
  if (guestId === undefined || guestId === null || guestId === "") return null;
  if (!isGuestId(guestId)) throw new Error('"guestId" is what guestId() gave you; your own id for a person is "customId"');
  return { guestId };
}
