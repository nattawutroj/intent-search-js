/** Who is on the page, and what they did, for an app whose browser asks the API itself. */
import { IntentSearchError, type Client, type GuestKeep, type GuestOptions, type Hit, type Person, type SearchEvent } from "@intent-search/core";
import { guestCookie, guestRule, isGuestId, newId, readCookie, sendEvents, toApiEvent } from "@intent-search/core/internal";

export interface BrowserGuest extends Omit<GuestOptions, "keep"> {
  /** How a guest is known. A function is asked each time, for a site that waits for consent. */
  keep?: GuestKeep | (() => GuestKeep) | undefined;
}

/** A result, and a way to say that it was opened. */
export type LiveHit<D> = Hit<D> & {
  /** Call it when somebody opens this result. It does not wait and does not throw. */
  click(): void;
};

/** This browser's guest, made the first time somebody asks. */
export function createGuest(guest: GuestKeep | BrowserGuest | undefined): () => Person | null {
  const rule = guestRule(guest);
  let held: string | undefined;
  return () => {
    if (typeof document === "undefined") return null;
    const keep = rule.keep();
    const known = readCookie(document.cookie, rule.name);
    const how = { secure: window.location.protocol === "https:", httpOnly: false };
    if (keep !== "cookie") {
      // Somebody took their consent back.
      if (known !== null) document.cookie = guestCookie(rule, null, how);
      return keep === "memory" ? { guestId: (held ??= newId()) } : null;
    }
    held = isGuestId(known) ? known : (held ?? newId());
    document.cookie = guestCookie(rule, held, how);
    return { guestId: held };
  };
}

/** Sends in the background: the page goes on, and is told of a mistake in the console and nowhere else. */
export function sendQuietly(client: Client, events: SearchEvent | readonly SearchEvent[], person: Person | null, expired: () => void): void {
  const all = ([events].flat() as SearchEvent[]).map((event) => toApiEvent(event, person));
  if (all.length === 0) return;
  sendEvents(client, all).catch((error: unknown) => {
    if (error instanceof IntentSearchError && error.code === "user_token_expired") {
      expired();
      // Counted for the search all the same. It is only nobody's.
      return sendEvents(client, all.map(({ user_token: _, ...event }) => event)).catch(() => {});
    }
    if (!(error instanceof IntentSearchError) || !error.temporary) console.warn(error);
  });
}
