/**
 * Events from a page, through your own server.
 *
 * A page could send them to the API itself. Through your server is better in
 * three ways: the server knows who signed in, so nobody can say they are
 * somebody else; a cookie that a server sets lasts, where some browsers drop
 * one a script set after a week; and there is no other site for a blocker to
 * stop.
 */
import { IntentSearchError, type Client } from "./client.js";
import { sendEvents, toApiEvent, type EventType, type SearchEvent } from "./events.js";
import { guestCookie, isGuestId, readCookie, type GuestRule } from "./guest.js";

export interface ReceiveOptions {
  /**
   * What a page may send. Not `purchase`, unless you say so: anybody can send
   * what a page can, and your server knows which orders are real.
   */
  accept?: readonly EventType[] | undefined;
}

/** What a page sends. `visit` is a random id the page made when it was loaded. */
export interface Sent {
  visit: string;
  events: readonly SearchEvent[];
}

const ACCEPTED: readonly EventType[] = ["click", "add_to_cart", "convert"];
const KEYS = new Set(["type", "id", "queryId", "position", "group", "eventId", "price", "quantity", "currency"]);
/** Events in one request: a page sends one or two. */
const MOST = 20;
const LARGEST = 32 * 1024;

/** Whether the browser asked over https, which a proxy in front of the app may have ended. */
export const isSecure = (headers: Headers, url?: string): boolean => (headers.get("x-forwarded-proto") ?? url ?? "").startsWith("https");

const refused = (status: number, error: string) => Response.json({ error }, { status });

export async function receiveEvents(
  request: Request,
  client: Client,
  customId: string | null,
  guest: GuestRule,
  { accept = ACCEPTED }: ReceiveOptions = {},
): Promise<Response> {
  // A browser says where a request came from. Another site's page would send its visitors' clicks as if they were made here.
  const from = request.headers.get("sec-fetch-site");
  if (from !== null && from !== "same-origin") return refused(403, "events are taken from this site's own pages");
  const text = await request.text();
  if (text.length > LARGEST) return refused(413, "too large");
  const sent = read(text, accept);
  if (typeof sent === "string") return refused(400, sent);

  const keep = await guest.keep();
  const known = readCookie(request.headers.get("cookie"), guest.name);
  const guestId = keep === false ? null : keep === "cookie" && isGuestId(known) ? known : sent.visit;
  const person = customId !== null ? { customId } : guestId === null ? null : { guestId };
  const headers = new Headers();
  // Set again at each event, so that it lasts from the last one. And taken away once the answer is no longer "cookie".
  if (keep === "cookie" ? customId === null : known !== null) {
    headers.append("set-cookie", guestCookie(guest, keep === "cookie" ? guestId : null, { secure: isSecure(request.headers, request.url), httpOnly: true }));
  }
  const said = (error: IntentSearchError) => Response.json({ error: error.message, code: error.code }, { status: error.status || 503, headers });
  try {
    const { error } = await sendEvents(client, sent.events.map((event) => toApiEvent(event, person)));
    return error === null ? new Response(null, { status: 204, headers }) : said(error);
  } catch (error) {
    if (!(error instanceof IntentSearchError)) throw error;
    return said(error);
  }
}

/** What was sent, or what is wrong with it. */
function read(text: string, accept: readonly EventType[]): Sent | string {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return "the body is not JSON";
  }
  const { visit, events } = (body ?? {}) as Partial<Sent>;
  if (!isGuestId(visit)) return '"visit" is a random UUID';
  if (!Array.isArray(events) || events.length === 0 || events.length > MOST) return `"events" is a list of 1 to ${MOST}`;
  for (const event of events as unknown[]) {
    if (event === null || typeof event !== "object") return "an event is an object";
    for (const [key, value] of Object.entries(event)) {
      if (!KEYS.has(key)) return `a page cannot send "${key}" with an event`;
      if (value !== null && typeof value !== "string" && typeof value !== "number") return `"${key}" is text or a number`;
    }
    const { type, id, eventId } = event as { type?: EventType; id?: unknown; eventId?: unknown };
    if (type === undefined || !accept.includes(type)) {
      return type === "purchase" ? "a purchase is sent by your server, with events.send()" : `"type" is one of ${accept.join(", ")}`;
    }
    if (id === undefined || id === null || id === "") return 'an event needs the "id" of its record';
    if (type === "purchase" && !eventId) return 'a purchase needs an "eventId" made from your order';
  }
  return { visit, events: events as SearchEvent[] };
}
