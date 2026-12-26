/**
 * Somebody who has not signed in, and how they are known the next time.
 *
 * A guest is a random id and nothing else. Whoever holds it is that guest, so
 * it is made of enough randomness that nobody can guess another's.
 */

/**
 * - `cookie`: from the first thing they do until `days` after the last.
 * - `memory`: until the page is loaded again. Nothing is stored on their device.
 * - `false`: not at all. What they do is counted, and is nobody's.
 */
export type GuestKeep = "cookie" | "memory" | false;

export interface GuestOptions {
  /**
   * How a guest is known. A function is asked on every request, for a site that
   * waits for consent: `keep: async () => ((await agreed()) ? "cookie" : "memory")`.
   */
  // Only a promise: beside a plain value TypeScript reads "cookie" in an async function as any string, and refuses it.
  keep?: GuestKeep | (() => Promise<GuestKeep>) | undefined;
  /** The cookie's name. `intent_search_guest` unless you say otherwise. */
  name?: string | undefined;
  /** Days the cookie lasts after the last thing the guest did. 90 unless you say otherwise, as long as an event is kept. */
  days?: number | undefined;
  /** Share the guest between your subdomains: `shop.example`. */
  domain?: string | undefined;
}

export interface GuestRule {
  keep(): GuestKeep | Promise<GuestKeep>;
  readonly name: string;
  readonly days: number;
  readonly domain: string | undefined;
}

/** The longest a browser keeps a cookie. */
const LONGEST = 400;

export function guestRule(guest: GuestKeep | (Omit<GuestOptions, "keep"> & { keep?: GuestKeep | (() => GuestKeep | Promise<GuestKeep>) | undefined }) = "cookie"): GuestRule {
  const { keep = "cookie", name = "intent_search_guest", days = 90, domain } = typeof guest === "object" ? guest : { keep: guest };
  if (!/^[\w-]+$/.test(name)) throw new Error('"guest.name" is a cookie\'s name: letters, digits, - and _');
  if (!(days > 0 && days <= LONGEST)) throw new Error(`"guest.days" is from 1 to ${LONGEST}`);
  return { keep: typeof keep === "function" ? keep : () => keep, name, days, domain };
}

const GUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export const isGuestId = (value: unknown): value is string => typeof value === "string" && GUEST_ID.test(value);

/** A random id. `crypto.randomUUID` is missing from a page opened over plain http, such as a phone on the same wifi. */
export function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

/** One cookie's value out of a `Cookie` header or `document.cookie`. */
export function readCookie(cookies: string | null, name: string): string | null {
  for (const part of (cookies ?? "").split(";")) {
    const cut = part.indexOf("=");
    if (part.slice(0, cut).trim() === name) return part.slice(cut + 1).trim();
  }
  return null;
}

/** The cookie as it is set, or with `null` as it is taken away. */
export function guestCookie(rule: GuestRule, id: string | null, how: { secure: boolean; httpOnly: boolean }): string {
  return [
    `${rule.name}=${id ?? ""}`,
    "Path=/",
    `Max-Age=${id === null ? 0 : Math.round(rule.days * 86_400)}`,
    "SameSite=Lax",
    ...(rule.domain === undefined ? [] : [`Domain=${rule.domain}`]),
    ...(how.secure ? ["Secure"] : []),
    ...(how.httpOnly ? ["HttpOnly"] : []),
  ].join("; ");
}
