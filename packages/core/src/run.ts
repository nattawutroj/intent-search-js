/** Make a search and draw it, whichever side of the network the page is drawn on. */
import type { V1 } from "./api.js";
import { IntentSearchError, type CallOptions, type Client } from "./client.js";
import type { Person } from "./events.js";
import type { FilterSet, Filters } from "./filters.js";
import { toSearchAsk, type SearchOptions } from "./request.js";
import type { Fields } from "./schema.js";
import type { SearchParams } from "./url.js";
import type { ResultState } from "./view.js";

export interface Got {
  reply: V1.SearchReply | null;
  error: IntentSearchError | null;
  /** The part of the site it was made in, for the events that follow. */
  group?: string | null;
  state?: ResultState;
}

/**
 * An outage, a rate limit or a used-up quota is an answer the page has to draw,
 * so it comes back as one. A wrong key or a field the dataset does not have is a
 * mistake to be seen while the page is being built, so it throws.
 */
export async function runSearch<S extends Fields>(
  client: Client,
  set: FilterSet<Filters>,
  params: SearchParams,
  options: SearchOptions<S>,
  how: CallOptions & { person?: Person | null | undefined } = {},
): Promise<Got> {
  const group = options.group ?? null;
  try {
    const reply = await client.call("POST /v1/search", toSearchAsk(params, set, options, how.person), how);
    if (reply.total > 0 || !narrowsOutsideFilters(params, set)) return { reply, error: null, group };
    /*
     * Nothing, with a condition on. The API counts what `filters` left out and
     * cannot count what `where` did, so this is the one case that takes a second
     * question: is there anything with nothing ticked?
     */
    const bare = await client.call(
      "POST /v1/search",
      { ...toSearchAsk({ ...params, filters: {}, page: 1, rows: null }, set, options), counts: false, size: 1 },
      how,
    );
    return { reply, error: null, group, state: bare.total > 0 ? "filtered_out" : "empty" };
  } catch (error) {
    if (error instanceof IntentSearchError && error.temporary) return { reply: null, error, group };
    throw error;
  }
}

function narrowsOutsideFilters(params: SearchParams, set: FilterSet<Filters>): boolean {
  const fields = new Set<string>();
  return Object.entries(set.filters).some(([name, filter]) => {
    if ((params.filters[name] ?? []).length === 0) return false;
    if (filter.kind === "when" || filter.kind === "custom" || fields.has(filter.field)) return true;
    fields.add(filter.field);
    return false;
  });
}
