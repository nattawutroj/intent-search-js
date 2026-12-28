/**
 * Every request and reply of intent-search's `/v1`, as TypeScript.
 *
 * Copy this file into your project and import the namespace:
 *
 *   import type { V1 } from "./intent-search"
 *
 *   const ask = { query: "serum", mode: "auto" } satisfies V1.SearchAsk
 *   const reply = (await res.json()) as V1.SearchReply
 *
 * It is the source the reference is held to, not a copy of it. Every example
 * on `/docs` is written as a value of these types, the API's handlers are
 * typed by them, and every example is sent to a running API and its reply
 * checked against them. A field here is a field the API sends.
 *
 * Types only, with no imports and nothing that runs, so the file is served
 * byte for byte and drops into any TypeScript project. Offered by the
 * deployment that answers it rather than published as a package, so it always
 * describes the API it came from.
 */

export namespace V1 {
  // -- shared ----------------------------------------------------------------

  /** Anything JSON carries, which is what a record of yours is made of. */
  export type Json =
    | string
    | number
    | boolean
    | null
    | Array<Json>
    | { [key: string]: Json }

  /** A whole number. TypeScript has no word for one, and other languages do. */
  export type Integer = number

  /** One of your records, stored whole and handed back whole, nested fields and all. */
  export type Document = { [field: string]: Json }

  /** A request that sends nothing: the path says it all. */
  export type Nothing = Record<string, never>

  /**
   * What every reply may carry beside its answer. A warning never changes the
   * answer — the status and every other key are what they would have been —
   * so code that ignores it keeps working, and it says what to fix.
   */
  export interface Replied {
    warnings?: Array<Warning>
  }

  export interface Warning {
    reason: "service_key_in_browser" | (string & {})
    message: string
  }

  /**
   * Every refusal, whatever its status. `error` is one English sentence that
   * says what to change, written for a person and reworded when it can be
   * clearer; `code` is the word to branch on, and does not change.
   * `from: "engine"` marks a sentence the search index wrote.
   */
  export interface ErrorReply extends Replied {
    error: string
    /** Open-ended, so a code added later still type-checks: treat an unknown one by its status. */
    code: ErrorCode | (string & {})
    /** The same as the `x-request-id` header every reply carries. Send it with a question. */
    request_id: string
    from?: "engine"
  }

  export type ErrorCode =
    | "invalid_request"
    | "invalid_query_id"
    | "event_too_old"
    | "search_too_slow"
    | "record_too_large"
    | "missing_key"
    | "invalid_key"
    | "invalid_user_token"
    | "user_token_expired"
    | "quota_exhausted"
    | "events_quota_exhausted"
    | "not_on_plan"
    | "rerank_not_on_plan"
    | "plan_limit"
    | "forbidden"
    | "service_key_required"
    | "origin_not_allowed"
    | "user_token_required"
    | "route_not_found"
    | "not_found"
    | "record_not_found"
    | "reindex_not_found"
    | "dataset_empty"
    | "method_not_allowed"
    | "conflict"
    | "idempotency_in_progress"
    | "body_too_large"
    | "unsupported_content_type"
    | "unprocessable"
    | "idempotency_key_reused"
    | "rate_limited"
    | "internal_error"
    | "sync_failed"
    | "upstream_failed"
    | "unavailable"

  /**
   * An answer smaller than the one asked for — beside the results, never
   * instead of them, because a quota degrades rather than fails. Branch on
   * `reason` and show `message`. Open-ended, so a reason added later still
   * type-checks and still carries a sentence somebody can act on.
   */
  export interface Degraded {
    asked: string
    served: string
    reason: DegradedReason | (string & {})
    message: string
    /** With `vectors_pending`: the records this search looks in that meaning could not find. */
    pending?: Integer
    /** Everything else withheld from the same request, when it was more than one thing. */
    also?: Array<Degraded>
  }

  export type DegradedReason =
    | "quota_exhausted"
    | "not_on_plan"
    | "not_enabled"
    | "not_ready"
    | "vectors_pending"
    | "model_changed"
    | "no_vector_supplied"
    | "page_size_capped"
    | "window_capped"
    | "pages_capped"
    | "no_page_cursors"
    | "facet_buckets_capped"
    | "not_loaded"
    | "unreachable"
    | "no_endpoint"
    | "bad_reply"
    | "sorted"
    | "no_question"

  // -- the schema --------------------------------------------------------------

  export type ValueType = "text" | "number" | "date" | "boolean"

  export type DateStep =
    | "minute"
    | "hour"
    | "day"
    | "week"
    | "month"
    | "quarter"
    | "year"

  /**
   * One band of a number or a date: `from` inclusive and `to` exclusive, so
   * `0–100` and `100–200` never both count the hundred.
   */
  export interface Band {
    from?: number
    to?: number
    label?: string
  }

  /**
   * How a field is offered as a filter. A number's is bands somebody drew,
   * because a list of every price is not a filter anyone can use. With no bands
   * (`"filter": true`) it is counted by its least and most, and takes any range.
   */
  export type FilterSpec =
    | { kind: "terms"; label?: string }
    | { kind: "range"; label?: string; ranges: Array<Band> }
    | { kind: "date"; label?: string; interval: DateStep }

  /**
   * One field as capabilities rather than index types: a brand is both found
   * by its words and filtered by its values, and you say so here without
   * declaring a second column for it.
   */
  export interface SchemaField {
    name: string
    type: ValueType
    search: false | { weight: number }
    /**
     * Whether the model reads this field for search by meaning. Only a
     * searched text field can be. A part number is searched and not read: it
     * is typed, and it tells a model nothing.
     */
    meaning: boolean
    filter: false | FilterSpec
    sort: boolean
  }

  /** A field as you write it: `true` stands for each capability's ordinary form. */
  export interface SchemaFieldAsk {
    name: string
    type: ValueType
    search?: boolean | { weight: number }
    /** Left out, a field keeps what it has, and a new searched text field is read. */
    meaning?: boolean
    /** `true` is a list of values for text and booleans, months for a date, and any range for a number. */
    filter?: boolean | FilterSpec
    sort?: boolean
  }

  /** A column a write kept in every record but left out of the index, and why. */
  export interface StoredOnly {
    name: string
    reason: string
  }

  /** What arrived in one field, so a misfit is counted rather than refused. */
  export interface FieldReport {
    types: {
      string: Integer
      number: Integer
      boolean: Integer
      object: Integer
      /** `null` or `""`: present in the record and saying nothing. */
      empty: Integer
    }
    indexed_as: ValueType | null
    /** Values kept in the record and left out of the index, because they do not fit its type. */
    not_indexed: Integer
  }

  /** One field a schema change would move, from what to what; `null` is absent. */
  export interface FieldChange {
    field: string
    from: SchemaField | null
    to: SchemaField | null
  }

  // -- searching ---------------------------------------------------------------

  /**
   * A filter a dataset offers, as a search reply names it: a schema field's
   * `filter`, with the field's name.
   */
  export type Filter =
    | { field: string; kind: "terms"; label?: string; size?: Integer }
    | { field: string; kind: "range"; label?: string; ranges: Array<Band> }
    | { field: string; kind: "date"; label?: string; interval: DateStep }

  /**
   * What a shopper ticked: a filter's name to the values chosen, always a list.
   * Values of one filter are OR and filters are AND. A range or date filter
   * takes the `key` of the bucket it was counted in, as the reply handed it out.
   * A range takes any other as well: `"15-40"`, from 15 and under 40, or its
   * `Bounds`.
   */
  export type Selection = { [field: string]: Array<string | number | boolean | Bounds> }

  /** A range of numbers said by its ends, for a slider: `{"gte": 15, "lte": 40}` holds what is 40. */
  export interface Bounds {
    gte?: number
    gt?: number
    lte?: number
    lt?: number
  }

  /**
   * One thing to count, under a filter's field or, for `where`, a name of yours.
   *
   * `size` is a list filter's: how many values, the most common first.
   * `ranges` are bands of your own for a number, counted in place of the
   * schema's, and `stats` adds its `min` and `max`.
   */
  export type CountAsk =
    | { size?: Integer }
    | { ranges?: Array<{ from?: number; to?: number }>; stats?: boolean }
    /** How many records this clause would leave, of those counted. */
    | { where: Clause }

  /**
   * One clause of the query DSL, such as `match`, `term`, `terms`, `range`,
   * `ids` or `bool`; the limits of `POST /v1/search` list every name. Typed
   * loosely because the DSL nests without end; the API checks it and names what
   * is wrong.
   */
  export type Clause = { [clause: string]: Json }

  /** One order: `"price"`, `"-price"`, `"price:desc"`, `{"price": "desc"}` or `{"field": "price", "order": "desc"}`. */
  export type SortKey =
    | string
    | { [field: string]: "asc" | "desc" | { order: "asc" | "desc" } }
    | { field: string; order?: "asc" | "desc" }

  /** At most four levels: each is asked only where all before it are equal. */
  export type Sort = SortKey | Array<SortKey>

  /**
   * A place in an order: a hit's `sort`, sent back as `search_after`. It ends
   * with the hit's id, so it does not expire when the index is reorganised.
   */
  export type Cursor = Array<string | number | boolean | null>

  export interface Highlight {
    /** Names, or names with `{}`: a field takes no options of its own, they go beside `fields`. */
    fields: Array<string> | { [field: string]: Nothing }
    pre_tags?: Array<string>
    post_tags?: Array<string>
    fragment_size?: Integer
    number_of_fragments?: Integer
  }

  /**
   * A vector you made yourself, compared with the ones made of your records;
   * leave it out and send `mode` to have one made for you.
   */
  export interface Knn {
    query_vector: Array<number>
    /** What made `query_vector`. It has to be the one `GET /v1/vectors` names: two models' vectors cannot be compared. */
    model: string
    /** What a record must pass to be compared at all. */
    filter?: Clause
    /** Not how many come back, which is `size`. */
    k?: Integer
    /** At least `k`. More is slower, and nearer to comparing with every record. Left out, ten times `k` and at least 1,000. */
    num_candidates?: Integer
    boost?: number
  }

  /** One aggregation of your own: `{"stats": {"field": "price"}}`, or `terms`, `range`, `histogram`, `date_histogram`, `cardinality`, `avg`, `sum`, `min`, `max`, `value_count`, `percentiles`, `top_hits`, `significant_terms`, `filter`, `filters`, nested with `aggs`. */
  export type AggregationAsk = { [kind: string]: Json }

  export interface Hit {
    id: string
    /** Orders this one reply. Not a percentage, and not comparable with another search's. */
    score: number
    /** Which ranking put it here, for a storefront to label. */
    matched: "words" | "meaning" | "both"
    /**
     * How the words found it: as typed, only through a longer word beginning
     * with one typed, or by a wider question because the words as typed found
     * nothing. Absent when meaning alone found it.
     */
    words?: "typed" | "compound" | "widened"
    /** Absent from a search by meaning, whose fused order has no cursor. */
    sort?: Cursor
    /** Absent with `_source: false`. */
    document?: Document
    /** Fragments per field. Not HTML-escaped: escape them before they reach a page. */
    highlight?: { [field: string]: Array<string> }
    /** How the score was reached, with `explain` and a service key. */
    explanation?: string
  }

  export interface Bucket {
    key: string
    count: Integer
    /** A range or date bucket's edges, a date's as epoch milliseconds. */
    from?: number
    to?: number
    /** `significant_terms` only. */
    score?: number
    aggregations?: { [name: string]: Aggregation }
  }

  /** Values and how many records hold each — the shape every filter's counts have. */
  export interface Buckets {
    buckets: Array<Bucket>
    /** Records holding a value left out of `buckets`, once per value they hold: not a number of values. */
    other: Integer
    /** Records with no value here at all. */
    missing: Integer
    /** Distinct values left out of `buckets`; a terms count's only. */
    other_values?: Integer
    /** A number filter's least and most, with `stats` or when it has no bands; `null` when no record counted has a number. */
    min?: number | null
    max?: number | null
  }

  /**
   * One count, by name. A filter's is always `Buckets`, under its field's name;
   * one you sent in `aggs` comes back under your name in its kind's shape, so
   * narrow with `"buckets" in a` before reading buckets.
   */
  export type Aggregation =
    | Buckets
    /** What a `where` in `counts` would leave. */
    | { count: Integer }
    | { value: number; exact: boolean; missing: Integer }
    | {
        values: { [percent: string]: number }
        count: Integer
        exact: false
        missing: Integer
      }
    | { hits: Array<{ id: string; score: number }> }
    | { value: number | null; missing: Integer }
    | {
        count: Integer
        min: number
        max: number
        sum: number
        avg: number
        missing: Integer
      }

  /**
   * Which of words and meaning answered, and why — a union, so the answer that
   * spends a search by meaning can only carry a reason that does.
   */
  export type Answered =
    | {
        by: "words"
        reason:
          | "looks_like_a_code"
          | "looks_like_a_name"
          | "meaning_withheld"
          | "meaning_not_enabled"
          | "no_query_text"
          | "sort_asked"
          | "collapse_asked"
          | "mode_asked"
          | "no_mode"
        message: string
      }
    | {
        by: "meaning"
        reason:
          | "reads_like_a_need"
          | "words_found_nothing"
          | "vector_supplied"
          | "mode_asked"
        message: string
      }

  /** A typed word that also read as the longer words beginning with it; every exact hit is still there, first. */
  export interface Reached {
    word: string
    compounds: Array<string>
    /** Longer words a cap left out. */
    left_out?: Integer
  }

  /**
   * What a question that found nothing as typed was widened to. Its presence is
   * the signal to say "no exact matches", and its keys come in any subset, so
   * test for it rather than for one of them.
   */
  export interface Broadened {
    split?: Array<{
      word: string
      parts: Array<string>
      by: "dictionary" | "analyzer"
    }>
    prefixed?: Array<string>
    required?: "all" | "most" | "any"
  }

  /** A rerank that happened, or the text for you to rerank; one that failed is in `degraded`. */
  export type Reranked =
    /** `ordered` is how many results the model read and put in order: the first 20 at most. Any after them follow in the search's own order. */
    | { reranked: true; mode: "inline"; ordered: Integer }
    /** Nothing for a model to do: the order you got is the one to show. */
    | {
        reranked: false
        mode: "inline"
        skipped: "code" | "past_window" | "nothing_to_order"
        message: string
      }
    | {
        reranked: false
        mode: "candidates"
        candidates: Array<{ id: string; text: string }>
      }

  /** What the counts in `aggregations` were taken over. */
  export type CountedFrom = "matches" | "words" | "all"

  // -- meaning -----------------------------------------------------------------

  /** Work that stopped for over a minute. Every reason is on our side, and nothing is lost. */
  export interface Stalled {
    reason:
      | "worker_offline"
      | "model_unavailable"
      | "model_mismatch"
      | "engine_unavailable"
      | "engine_refused"
    /** When it started; `null` when the work has never run. */
    since: string | null
    message: string
  }

  // -- POST /v1/documents ------------------------------------------------------

  export interface DocumentsAsk {
    /** 1 to 5,000, each carrying the dataset's id field (`id` unless `id_field` says otherwise). */
    documents: Array<Document>
  }

  /** The schema a first batch was read as, said so it can be changed without sending anything again. */
  export interface InferredSchema {
    inferred: true
    id_field: string
    fields: Array<SchemaField>
    stored_only: Array<StoredOnly>
    note: string
  }

  export interface DocumentsReply extends Replied {
    received: Integer
    /** Distinct ids. */
    stored: Integer
    /** New or changed since what was stored. */
    changed: Integer
    /**
     * Of `changed`, the records that differ only in fields the schema does not
     * index. Stored at once; a sync has nothing to send for them and they are
     * not counted as writes. Absent when there are none.
     */
    stored_only_changed?: Integer
    duplicates?: Integer
    duplicates_note?: string
    schema?: InferredSchema
    report: { [field: string]: FieldReport }
    note: string
  }

  // -- GET /v1/documents ---------------------------------------------------------

  export interface DocumentsListAsk {
    /** Ids a page, 1 to 5,000. 1,000 when left out. */
    size?: Integer
    /** The previous page's `next`. */
    after?: string
  }

  export interface DocumentsListReply extends Replied {
    /** The id of every record stored, published or not, in one steady order. */
    ids: Array<string>
    /** Present only while more are left. */
    next?: string
  }

  // -- POST /v1/documents/remove -----------------------------------------------

  export interface DocumentsRemoveAsk {
    ids: Array<string>
  }

  export interface DocumentsRemoveReply extends Replied {
    removed: Integer
    /** The first twenty ids that were not there, which is not an error. */
    missing?: Array<string>
    missing_count?: Integer
    note: string
  }

  // -- GET /v1/documents/:id ---------------------------------------------------

  export type DocumentAsk = Nothing

  export interface DocumentReply extends Replied {
    id: string
    document: Document
    /** `false` while the stored version waits for a sync, and searches still see the one before. */
    published: boolean
    updated_at: string
  }

  // -- DELETE /v1/documents/:id ------------------------------------------------

  export type DocumentDeleteAsk = Nothing

  export type DocumentDeleteReply = DocumentsRemoveReply

  // -- POST /v1/sync -----------------------------------------------------------

  export type SyncAsk = Nothing

  export interface SyncReply extends Replied {
    /** Records new or changed since the last sync, not every record. It includes ones we changed ourselves, which are not counted as writes. */
    sent: Integer
    deleted: Integer
    /** The index had lost the dataset and was sent every record again: a recovery, not an error. */
    reregistered?: boolean
  }

  // -- /v1/reindex -------------------------------------------------------------

  export type ReindexStartAsk = Nothing

  /**
   * One reload of the whole dataset, wherever it has got to.
   *
   * `open` takes records. `building` is a new index being made beside the one
   * searches use. `done` is the moment it took over.
   */
  export interface Reindex extends Replied {
    reindex_id: string
    status: "open" | "building" | "done" | "failed" | "cancelled"
    /** Distinct records sent to it so far. */
    records: Integer
    started_at: string
    /** While it is open: cancelled then, unless more records arrive first. */
    expires_at?: string
    /** While it is building and cannot start yet: the dataset's vectors are being made. */
    waiting_for?: "vectors"
    /** Against what the dataset held before, once that is known. */
    added?: Integer
    updated?: Integer
    removed?: Integer
    finished_at?: string
    /** Why it failed. The index searches use was not touched. */
    message?: string
  }

  export type ReindexStartReply = Reindex

  export interface ReindexDocumentsAsk {
    /** 1 to 5,000, as `POST /v1/documents` takes them. */
    documents: Array<Document>
  }

  export interface ReindexDocumentsReply extends Replied {
    received: Integer
    /** Distinct records in the whole reindex now. Compare it with your own count before publishing. */
    records: Integer
    duplicates?: Integer
    /** Only on a dataset nobody had shaped: what this batch was read as. */
    schema?: InferredSchema
    report: { [field: string]: FieldReport }
  }

  export type ReindexPublishAsk = Nothing
  export type ReindexPublishReply = Reindex
  export type ReindexAsk = Nothing
  export type ReindexReply = Reindex
  export type ReindexCancelAsk = Nothing
  export type ReindexCancelReply = Reindex

  // -- POST /v1/search ---------------------------------------------------------

  export interface SearchAsk {
    /** A string is what somebody typed, letter for letter, every word required; an object is the DSL. */
    query?: string | Clause
    mode?: "auto" | "keyword" | "vector" | "hybrid"
    filters?: Selection
    /**
     * Narrows the results, every count and what meaning may choose from, as if
     * the dataset held nothing else. A list is AND; `bool` nests AND, OR and NOT.
     * `term` and `terms` on a filter match its whole value. An empty one
     * narrows nothing: it is a filter, not a wall between customers.
     */
    where?: Clause | Array<Clause>
    /** What to count beside the results, in place of every filter as the schema has it. `false` counts nothing. */
    counts?: false | { [name: string]: CountAsk }
    size?: Integer
    from?: Integer
    /** A previous page's `next`, or an entry of `pages`; never beside `from`. */
    search_after?: Cursor
    /** The last page a page bar links to; the reply's `pages` holds the cursor that starts each. */
    pages?: Integer
    /** A search by meaning orders by closeness alone, so beside one only `{"_score": "desc"}` is taken. */
    sort?: Sort
    _source?: boolean | Array<string>
    /**
     * One result for each value of a field, the best of them. The field is a
     * list filter, a number, a date or a boolean. Only words can group, and never
     * beside `sort`, `search_after` or `pages`.
     */
    collapse?: { field: string }
    /** At most 500 in one search, nested ones included. Sent in place of the counts of the filters. */
    aggs?: { [name: string]: AggregationAsk }
    post_filter?: Clause
    highlight?: Highlight
    track_total_hits?: boolean
    rerank?: "candidates" | "inline"
    /** A service key's only: an explanation describes the whole dataset. */
    explain?: boolean
    /** On unless `false`; also read from `?broaden=`. */
    broaden?: boolean
    knn?: Knn
    /** Orders the results by what this person has opened and bought. At most one of these three. */
    user_id?: string
    user_token?: string
    anonymous_id?: string
    /**
     * Your own name for the part of your site this search is in, such as
     * `shoes`. A person's preferences are then read from what they did there.
     */
    group?: string
    /** Beside `group`: `all` reads what this person did in every group. `group` when left out. */
    preferences_from?: "group" | "all"
  }

  export interface SearchReply extends Replied {
    /** Names this search. Send it with the clicks and purchases that follow. */
    query_id: string
    /** After what was ticked. */
    total: Integer
    /** `false` only when `total` is a lower bound, which a hybrid can be. */
    total_is_exact: boolean
    /** Absent while the dataset holds nothing yet. */
    took_us?: Integer
    hits: Array<Hit>
    /** Present only while more results exist: no `next` means this was the last page. */
    next?: Cursor
    /** Page number to the `search_after` that starts it, for a page bar. */
    pages?: { [page: string]: Cursor }
    /**
     * The records the query matches inside `where` and before anything is
     * ticked, so it is not `total`. Each filter's counts are over these, narrowed by what is ticked
     * in the other filters but not its own.
     */
    counted_over?: Integer
    counted_from?: CountedFrom
    /**
     * With something ticked in `filters`: how many records the words match
     * that the ticks leave out, `counted_over` minus `total`. Absent when
     * nothing is ticked, and on a search answered by meaning.
     */
    outside_filters?: Integer
    aggregations?: { [name: string]: Aggregation }
    /**
     * With `collapse`: the records found that have no value in its field. They
     * are in `total` and in no result.
     */
    ungrouped?: Integer
    /** Says what `ungrouped` is. */
    note?: string
    /** Every filter the dataset offers, an empty list when none. */
    filters: Array<Filter>
    answered: Answered
    degraded?: Degraded
    reached?: Array<Reached>
    broadened?: Broadened
    rerank?: Reranked
    /** Present when the search named a person. */
    personalized?: Personalized
    /** The query as it was planned, with `explain`. */
    plan?: string
  }

  /**
   * Whether the person's preferences moved the results. They never change which
   * records match, `total` or any count: only the order.
   */
  export type Personalized =
    | {
        applied: true
        /** What was preferred, with `explain`. */
        preferences?: Array<Preference>
      }
    | {
        applied: false
        reason:
          /** Nothing from this person in the last 90 days, or too little to say anything. */
          | "no_history"
          /** The dataset offers no list filter, and those are what a preference is made of. */
          | "no_filters"
          /** The search asked for an order of its own with `sort`. */
          | "sorted"
          /** `rerank: "inline"` had the last word on the order. */
          | "reranked"
          /** The search had no words to score, so every record scored the same. */
          | "unscored"
          /** The dataset holds nothing yet. */
          | "not_loaded"
          | (string & {})
        message: string
      }

  /** One value this person leans towards. */
  export interface Preference {
    /** A list filter of the dataset, such as `brand`. */
    field: string
    value: string
    /** From 0 to 1: how much of this person's activity had this value, less while there is little of it. */
    weight: number
  }

  // -- POST /v1/similar --------------------------------------------------------

  export interface SimilarAsk {
    id: string | number
    size?: Integer
    filters?: Selection
    /** As in `POST /v1/search`. */
    where?: Clause | Array<Clause>
    _source?: boolean | Array<string>
    /** Text fields likeness is read from when it is measured by words. */
    fields?: Array<string>
  }

  /** No `total` and no `next`: a strip of neighbours is not paged. */
  export interface SimilarReply extends Replied {
    query_id: string
    similar_to: string
    by: "meaning" | "words"
    /** Never the record itself. */
    hits: Array<Hit>
    degraded?: Degraded
  }

  // -- GET /v1/suggest ---------------------------------------------------------

  export type SuggestSource = "titles" | "queries" | "dictionary"

  /** Sent as the query string. */
  export interface SuggestAsk {
    /** What has been typed so far; send it even when empty. */
    q: string
    n?: Integer
    /** Where suggestions come from, not a cursor: one source, or several comma-separated in the order wanted. */
    from?: string
    field?: string
    /** The top products for what is typed, counted as one search. */
    products?: Integer
  }

  export interface SuggestReply extends Replied {
    query_id: string
    suggestions: Array<{ text: string; from: SuggestSource }>
    /** Absent while the dataset holds nothing yet. */
    sources?: Array<SuggestSource>
    products?: Array<Hit>
    degraded?: Degraded
  }

  // -- POST /v1/filters --------------------------------------------------------

  export type ValueOrder = "value" | "count" | "key"

  export interface ValueCount {
    value: string
    count: Integer
  }

  export interface FiltersAsk {
    query?: string
    filters?: Selection
    /** As in `POST /v1/search`. */
    where?: Clause | Array<Clause>
    size?: Integer
    /** `value` is alphabetical, with Thai in dictionary order, which byte order is not. */
    order?: ValueOrder
    /** As in `POST /v1/search`: on unless `false`. */
    broaden?: boolean
  }

  export interface FilterCounts {
    field: string
    kind: "terms" | "range" | "date"
    label?: string
    /** A terms filter's only. */
    order?: ValueOrder
    values: Array<ValueCount>
    other: Integer
    other_values: Integer
    missing: Integer
    /** A number filter's with no bands, whose `values` are empty. */
    min?: number | null
    max?: number | null
    /** Where to page the rest when `other_values` is above 0, since this path has no cursor. */
    note?: string
  }

  export interface FiltersReply extends Replied {
    counted_over: Integer
    filters: Array<FilterCounts>
  }

  // -- POST /v1/filters/:field -------------------------------------------------

  export interface FilterValuesAsk extends FiltersAsk {
    /**
     * Only the values with this in them: `nik` finds `Nike`. It looks among the
     * values, where `query` looks among the records they are counted over.
     */
    find?: string
    /** The previous page's `next`, in `key` order. */
    after?: string
  }

  export interface FilterValuesReply extends Replied {
    field: string
    /** A range or date filter is refused here: its values are the bands every search reply counts. */
    kind: "terms"
    label?: string
    order: ValueOrder
    counted_over: Integer
    values: Array<ValueCount>
    /** Records holding the values after this page, once per value. 0 on the last page. */
    other: Integer
    /** Values after this page. 0 on the last page. */
    other_values: Integer
    missing: Integer
    /** `key` order only, and only while values are left. */
    next?: string
    note?: string
  }

  // -- GET /v1/schema ----------------------------------------------------------

  export type SchemaAsk = Nothing

  export interface SchemaReply extends Replied {
    id_field: string
    fields: Array<SchemaField>
    /** Columns records carry that are not indexed, still handed back with every hit. */
    stored_only: Array<string>
    /** Columns intent-search writes for you, such as the categories' one. */
    generated?: Array<{ name: string; type: "text"; from: "categories" }>
    documents: { stored: Integer; pending: Integer }
    /** A change saved while vectors are being built. `fields` is what searches use until it applies. */
    waiting?: Waiting
  }

  /**
   * A change that rebuilds the index, saved while the dataset's vectors are
   * still being built and applied when they are ready, so no vector is made
   * twice. Another change made meanwhile is added to it.
   */
  export interface Waiting {
    id_field: string
    fields: Array<SchemaField>
    /** The categories saved with it, when the change was to them; empty stops sorting. */
    categories?: Array<Category>
    saved_at: string
    /** Why the last try to apply it failed. It is tried again within the hour. */
    error?: string
  }

  // -- PUT /v1/schema ----------------------------------------------------------

  export interface SchemaPutAsk {
    id_field?: string
    /** The whole list: a field left out stops being indexed and is still stored and returned. */
    fields?: Array<SchemaFieldAsk>
    /** In the body only; `?dry_run=` in the URL is refused before anything changes. */
    dry_run?: boolean
  }

  export type SchemaPutReply = SchemaDryRun | SchemaApplied

  export interface SchemaDryRun extends Replied {
    dry_run: true
    changes: Array<FieldChange>
    id_field?: { from: string; to: string }
    /** Whether every record would be written again, the one cost a change has. */
    reindex: boolean
    documents: Integer
  }

  export interface SchemaApplied extends SchemaReply {
    reindexed: Integer
  }

  // -- GET and PUT /v1/synonyms ------------------------------------------------

  export type SynonymsAsk = Nothing

  export interface SynonymsReply extends Replied {
    groups: Array<Array<string>>
  }

  /** The whole list at once, because a backend keeps its vocabulary as a file. */
  export interface SynonymsPutAsk {
    groups: Array<Array<string>>
  }

  export type SynonymsPutReply = SynonymsReply

  // -- GET and PUT /v1/origins -------------------------------------------------

  export type OriginsAsk = Nothing

  export interface OriginsReply extends Replied {
    origins: Array<string>
  }

  export interface OriginsPutAsk {
    /** `https://shop.example.com`, `https://*.example.com`, or `http://localhost:*` for any port on this machine. */
    origins: Array<string>
  }

  export type OriginsPutReply = OriginsReply

  // -- GET and PUT /v1/vectors -------------------------------------------------

  export interface VectorsAsk {
    /**
     * Some of the records, as the JSON of what `POST /v1/search` takes in
     * `where`, such as `{"ids":{"values":["sku-1"]}}`. The reply's `matching`
     * is about them.
     */
    where?: string
  }

  /** Every key but `enabled` and `ready` is `null` on a dataset that never switched meaning on. */
  export interface VectorsReply extends Replied {
    enabled: boolean
    ready: boolean
    model: string | null
    progress: { done: Integer; total: Integer } | null
    phase:
      | "queued"
      | "copying"
      | "filling"
      | "committing"
      | "ready"
      | "failed"
      | (string & {})
      | null
    /** An estimate from the speed so far, and `null` until there is one. */
    eta_seconds: Integer | null
    /** Records saved after the vectors went live and still waiting for theirs; `null` while the first fill runs. */
    pending: Integer | null
    stalled: Stalled | null
    /** Only with `where`: how many records match it, and how many of those meaning can find. `null` until `ready`. */
    matching?: { done: Integer; total: Integer } | null
  }

  export interface VectorsPutAsk {
    enabled: boolean
  }

  export type VectorsPutReply = VectorsReply

  // -- GET and PUT /v1/categories ----------------------------------------------

  export interface Category {
    name: string
    /** Read by the model, never shown. */
    description?: string
    examples?: Array<string>
  }

  export type CategoriesAsk = Nothing

  export type CategoriesReply = Uncategorized | Categorized

  export interface Uncategorized extends Replied {
    categories: Array<never>
    /** A list saved while vectors are being built, applied when they are ready. */
    waiting?: Waiting
  }

  export interface Categorized extends Replied {
    /** The column the category is written to, beside your own. */
    field: string
    categories: Array<Category>
    from?: Array<string>
    /**
     * How near, as a cosine from 0 to 1, a record must be to its nearest
     * category to be put in it; the one sent, or the default.
     */
    min_score: number
    version: Integer
    /** `null` until sorting has started. */
    model: string | null
    /** `unfit`: sorted, and nearer no category than `min_score`, so in none. */
    progress: { sorted: Integer; total: Integer; unfit: Integer }
    updated_at: string
    /** A list saved while vectors are being built, applied when they are ready. */
    waiting?: Waiting
  }

  export interface CategoriesPutAsk {
    /** An empty list stops sorting. */
    categories: Array<Category>
    field?: string
    from?: Array<string>
    /** 0 to 1. Changing only this sorts nothing again. */
    min_score?: number
  }

  export type CategoriesPutReply = CategoriesReply

  // -- POST /v1/events ---------------------------------------------------------

  /** What somebody did. These four and no other: `convert` is any success of your own, such as a booking. */
  export type EventType = "click" | "add_to_cart" | "purchase" | "convert"

  /**
   * Somebody opened a record, put it in the cart, bought it, or did what you
   * count as a success.
   *
   * Who did it is at most one of three. `user_id` is your own id for somebody
   * signed in, and only a service key may send it. `user_token` stands for the
   * same person in a page, made by your server with `POST /v1/user-tokens`.
   * `anonymous_id` is a random UUID your page made for somebody not signed in.
   */
  export interface Event {
    /** Your own id for this event, 1 to 128 characters. The same id sent twice is kept once. */
    event_id: string
    type: EventType
    document_id: string
    /** Your own name for the part of your site it happened in: 1 to 64 characters with no spaces. */
    group?: string
    /**
     * The `query_id` of the reply the record was in. Leave it out when no search
     * led here, or when you don't have it: an event that isn't a click then
     * takes it from the last click this person made on this record.
     */
    query_id?: string
    /** Where the record stood in the results, counted from 1. */
    position?: Integer
    user_id?: string
    user_token?: string
    anonymous_id?: string
    /** When it happened, ISO 8601. Leave it out for now. */
    at?: string
    /** What one cost, how many, and the three-letter currency. Not a click's. */
    price?: number
    quantity?: Integer
    currency?: string
  }

  export interface EventsAsk {
    /** 1 to 1,000. */
    events: Array<Event>
  }

  export interface EventsReply extends Replied {
    received: Integer
    /** Kept now, for the first time. */
    stored: Integer
    /** Already kept under the same `event_id`, or twice in this request. */
    duplicates?: Integer
    /** Sent without a `query_id` and counted for a search, by the same person's click or cart on the record. */
    matched?: Integer
    /** Kept, but the search was more than 7 days ago, so not counted for its term. */
    late?: Integer
    /** Up to 20 `document_id`s this dataset does not hold. Their events are kept. */
    unknown_documents?: Array<string>
  }

  // -- POST /v1/user-tokens ----------------------------------------------------

  export interface UserTokensAsk {
    user_id: string
    /** Seconds, 60 to 604800. A day when left out. */
    expires_in?: Integer
  }

  export interface UserTokensReply extends Replied {
    user_token: string
    user_id: string
    expires_at: string
  }

  // -- GET /v1/users/:id -------------------------------------------------------

  /** Sent as the query string. */
  export interface UserAsk {
    /** `true` when the id is an `anonymous_id`. */
    anonymous?: boolean
    /** Events a page, 1 to 1,000. */
    size?: Integer
    /** The previous page's `next`. */
    after?: string
  }

  export interface UserReply extends Replied {
    id: string
    anonymous: boolean
    /** Worked out from the events now, so it is never behind them. */
    preferences: Array<Preference>
    /** Newest first. */
    events: Array<StoredEvent>
    /** Present only while older events are left. */
    next?: string
  }

  /** An event as it is kept. The person is the one asked about. */
  export interface StoredEvent {
    event_id: string
    type: EventType
    document_id: string
    group?: string
    /** As sent, or the one of this person's click on the same record. */
    query_id?: string
    position?: Integer
    price?: number
    quantity?: Integer
    currency?: string
    at: string
  }

  // -- DELETE /v1/users/:id ----------------------------------------------------

  /** Sent as the query string. */
  export interface UserDeleteAsk {
    anonymous?: boolean
  }

  export interface UserDeleteReply extends Replied {
    id: string
    anonymous: boolean
    /** Events removed. 0 when there were none. */
    deleted: Integer
  }

  // -- POST /v1/users/:id/join -------------------------------------------------

  export interface UserJoinAsk {
    /** The guest who turned out to be this person. */
    anonymous_id: string
  }

  export interface UserJoinReply extends Replied {
    id: string
    anonymous_id: string
    /** Events that were the guest's and are this person's now. 0 the second time. */
    joined: Integer
  }

  // -- every route -------------------------------------------------------------

  /**
   * Each route's ask and reply by method and path, for a client typed once:
   *
   *   type Route = keyof V1.Routes
   *   declare function call<R extends Route>(route: R, ask: V1.Routes[R]["ask"]): Promise<V1.Routes[R]["reply"]>
   *
   * A `GET`'s ask is its query string and every other one is a JSON body;
   * `:id` and `:field` are filled into the path.
   */
  export interface Routes {
    "POST /v1/documents": { ask: DocumentsAsk; reply: DocumentsReply }
    "GET /v1/documents": { ask: DocumentsListAsk; reply: DocumentsListReply }
    "POST /v1/documents/remove": {
      ask: DocumentsRemoveAsk
      reply: DocumentsRemoveReply
    }
    "GET /v1/documents/:id": { ask: DocumentAsk; reply: DocumentReply }
    "DELETE /v1/documents/:id": {
      ask: DocumentDeleteAsk
      reply: DocumentDeleteReply
    }
    "POST /v1/sync": { ask: SyncAsk; reply: SyncReply }
    "POST /v1/reindex": { ask: ReindexStartAsk; reply: ReindexStartReply }
    "POST /v1/reindex/:id/documents": {
      ask: ReindexDocumentsAsk
      reply: ReindexDocumentsReply
    }
    "POST /v1/reindex/:id/publish": {
      ask: ReindexPublishAsk
      reply: ReindexPublishReply
    }
    "GET /v1/reindex/:id": { ask: ReindexAsk; reply: ReindexReply }
    "DELETE /v1/reindex/:id": {
      ask: ReindexCancelAsk
      reply: ReindexCancelReply
    }
    "POST /v1/search": { ask: SearchAsk; reply: SearchReply }
    "POST /v1/similar": { ask: SimilarAsk; reply: SimilarReply }
    "GET /v1/suggest": { ask: SuggestAsk; reply: SuggestReply }
    "POST /v1/filters": { ask: FiltersAsk; reply: FiltersReply }
    "POST /v1/filters/:field": { ask: FilterValuesAsk; reply: FilterValuesReply }
    "GET /v1/schema": { ask: SchemaAsk; reply: SchemaReply }
    "PUT /v1/schema": { ask: SchemaPutAsk; reply: SchemaPutReply }
    "GET /v1/synonyms": { ask: SynonymsAsk; reply: SynonymsReply }
    "PUT /v1/synonyms": { ask: SynonymsPutAsk; reply: SynonymsPutReply }
    "GET /v1/origins": { ask: OriginsAsk; reply: OriginsReply }
    "PUT /v1/origins": { ask: OriginsPutAsk; reply: OriginsPutReply }
    "GET /v1/vectors": { ask: VectorsAsk; reply: VectorsReply }
    "PUT /v1/vectors": { ask: VectorsPutAsk; reply: VectorsPutReply }
    "GET /v1/categories": { ask: CategoriesAsk; reply: CategoriesReply }
    "PUT /v1/categories": { ask: CategoriesPutAsk; reply: CategoriesPutReply }
    "POST /v1/events": { ask: EventsAsk; reply: EventsReply }
    "POST /v1/user-tokens": { ask: UserTokensAsk; reply: UserTokensReply }
    "GET /v1/users/:id": { ask: UserAsk; reply: UserReply }
    "DELETE /v1/users/:id": { ask: UserDeleteAsk; reply: UserDeleteReply }
    "POST /v1/users/:id/join": { ask: UserJoinAsk; reply: UserJoinReply }
  }
}
