"use client";
import type { HitRef, SearchEvent } from "@intent-search/core";
import { newId } from "@intent-search/core/internal";
import NextLink, { type LinkProps } from "next/link.js";
import { useInsertionEffect, useRef, type AnchorHTMLAttributes, type ComponentType, type MouseEvent, type ReactNode, type Ref } from "react";

/** Everything a `next/link` takes. */
export type NextLinkProps = Omit<LinkProps, "onClick"> &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, keyof LinkProps | "onClick"> & {
    onClick?: ((event: MouseEvent<HTMLAnchorElement>) => void) | undefined;
    children?: ReactNode;
    ref?: Ref<HTMLAnchorElement> | undefined;
  };

// The package is an ES module and next/link is not: what a default import is, differs between bundlers.
const Link = ((NextLink as unknown as { default?: unknown }).default ?? NextLink) as ComponentType<NextLinkProps>;

/** Where `init` puts the route that takes the events. */
const USUAL = "/api/intent-search";
let address: string = USUAL;

export interface EventsProviderProps {
  /** The route's address as a browser asks for it, so with the app's `basePath` if it has one. */
  path: `/${string}`;
  children?: ReactNode;
}

/**
 * Says where the route that takes the events is. An app needs it only when that
 * is not `/api/intent-search`. Put it in the root layout.
 *
 * ```tsx
 * <EventsProvider path="/api/shop-events">{children}</EventsProvider>
 * ```
 */
export function EventsProvider({ path, children }: EventsProviderProps): ReactNode {
  // Not a context: `sendEvent` is called from anywhere, and cannot read one. This
  // effect runs before every other kind, so an event sent as a page appears goes
  // to the right place too.
  useInsertionEffect(() => {
    address = path;
    return () => {
      address = USUAL;
    };
  }, [path]);
  return children;
}

/** This page, until it is loaded again. What a guest is known by when nothing is kept on their device. */
let visit: string | undefined;

/**
 * Tell your server what somebody did, which tells the API. It does not wait, does
 * not throw, and finishes though the page is about to change.
 *
 * ```tsx
 * <button onClick={() => sendEvent({ type: "add_to_cart", ...hit, price })}>
 * ```
 */
export function sendEvent(events: SearchEvent | readonly SearchEvent[]): void {
  // An id from here and not from the server, so that sending one again does not count it twice.
  const all = ([events].flat() as SearchEvent[]).map((event) => ({ ...event, eventId: event.eventId ?? newId() }));
  if (all.length === 0) return;
  const body = JSON.stringify({ visit: (visit ??= newId()), events: all });
  void post(body).then((ok) => {
    if (!ok) setTimeout(() => void post(body), 2_000);
  });
}

/** Whether there is nothing more to try. */
async function post(body: string): Promise<boolean> {
  try {
    const reply = await fetch(address, { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body });
    if (reply.ok || reply.status >= 500) return reply.ok;
    // A mistake in the page, or no route to take it: for whoever builds it, and nothing a visitor should notice.
    const said = reply.status === 404 ? "there is no route there. If yours is somewhere else, say where with <EventsProvider path> in your root layout" : await reply.text();
    console.warn(`intent-search: ${address} answered ${reply.status}: ${said}`);
    return true;
  } catch {
    return false;
  }
}

export type TrackedLinkProps = NextLinkProps & {
  /** What was opened. */
  hit: HitRef;
};

/** A double click opens a page once. */
const TWICE = 1_000;

export function TrackedLink({ hit, onClick, onAuxClick, ...link }: TrackedLinkProps) {
  const last = useRef(0);
  const opened = () => {
    const now = Date.now();
    if (now - last.current < TWICE) return;
    last.current = now;
    sendEvent({ type: "click", ...hit });
  };
  return (
    <Link
      {...link}
      onClick={(event) => {
        onClick?.(event);
        opened();
      }}
      // The middle button, which opens a new tab.
      onAuxClick={(event) => {
        onAuxClick?.(event);
        if (event.button === 1) opened();
      }}
    />
  );
}
