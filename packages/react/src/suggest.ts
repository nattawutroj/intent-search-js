"use client";
import type { Client, V1 } from "@intent-search/core";
import { IntentSearchError } from "@intent-search/core";
import { drawHits, type Schema } from "@intent-search/core/internal";
import type { Hit } from "@intent-search/core";
import { useEffect, useRef, useState } from "react";

export interface SuggestOptions {
  /** What has been typed so far. */
  query: string;
  /** How many suggestions. 8 unless you say otherwise. */
  size?: number | undefined;
  /** Where they come from, in the order wanted. */
  from?: readonly V1.SuggestSource[] | undefined;
  /** How many matching records to bring as well. Counted as a search. */
  records?: number | undefined;
  /** Milliseconds without a key pressed before asking. 200 unless you say otherwise. */
  debounce?: number | undefined;
  /** The fewest characters to ask for. 1 unless you say otherwise. */
  minLength?: number | undefined;
}

export interface Suggestions<D> {
  readonly suggestions: readonly { readonly text: string; readonly from: V1.SuggestSource }[];
  readonly records: readonly Hit<D>[];
  readonly pending: boolean;
  readonly error: IntentSearchError | null;
}

const NOTHING = { suggestions: [], records: [], pending: false, error: null } as const;
/** Somebody who deletes a letter gets the list from a second ago, without asking for it again. */
const REMEMBERED = 100;

export function createSuggest<D>(schema: Schema, client: () => Client) {
  return function useSuggest(options: SuggestOptions): Suggestions<D> {
    const { size = 8, records = 0, debounce = 200, minLength = 1 } = options;
    const query = options.query.trimStart().slice(0, 500);
    const from = options.from?.join(",");
    const [shown, setShown] = useState<Suggestions<D>>(NOTHING);
    const known = useRef(new Map<string, Suggestions<D>>());
    useEffect(() => {
      if (query.trim().length < minLength) {
        setShown(NOTHING);
        return;
      }
      const key = JSON.stringify([query, size, from, records]);
      const had = known.current.get(key);
      if (had) {
        setShown(had);
        return;
      }
      const stop = new AbortController();
      setShown((now) => ({ ...now, pending: true }));
      const timer = setTimeout(async () => {
        try {
          const ask = { q: query, n: size, ...(from === undefined ? {} : { from }), ...(records > 0 ? { products: records } : {}) };
          const reply = await client().call("GET /v1/suggest", ask, { signal: stop.signal });
          const got = {
            suggestions: reply.suggestions,
            records: drawHits<D>(schema, reply.products ?? [], { queryId: reply.query_id }, 0),
            pending: false,
            error: null,
          };
          if (known.current.size >= REMEMBERED) known.current.clear();
          known.current.set(key, got);
          setShown(got);
        } catch (error) {
          if (stop.signal.aborted) return;
          // A box that suggests nothing still searches, so this is told and not thrown.
          if (!(error instanceof IntentSearchError)) throw error;
          if (!error.temporary) console.error(error);
          setShown({ ...NOTHING, error });
        }
      }, debounce);
      return () => {
        clearTimeout(timer);
        stop.abort();
      };
    }, [query, size, from, records, debounce, minLength]);
    return shown;
  };
}
