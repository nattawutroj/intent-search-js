/** One typed call to the API, with a time limit and retries. */
import type { V1 } from "./api.js";

export const API_URL = "https://api.intent-search.dev";

export type Route = keyof V1.Routes;
export type Ask<R extends Route> = V1.Routes[R]["ask"];
export type Reply<R extends Route> = V1.Routes[R]["reply"];

/**
 * What of `T` JSON carries: `T` itself, with `never` where a function, a
 * `bigint` or anything else it has no word for would be lost, and a date as the
 * text it has to be written as.
 *
 * `V1.Document` alone refuses a record typed by an `interface`, because
 * TypeScript gives an interface no index signature, and refuses a `readonly`
 * list, because the reference's lists are not.
 */
type AsJson<T> = T extends V1.Json | undefined ? T : T extends (...args: never[]) => unknown ? never : T extends Date ? string : T extends object ? { [K in keyof T]: AsJson<T[K]> } : never;

/** A request that sends records, each typed as you have it. */
type WithRecords<R extends Route, T> = R extends "POST /v1/documents" | "POST /v1/reindex/:id/documents" ? Omit<Ask<R>, "documents"> & { readonly documents: readonly (T & AsJson<T>)[] } : never;

export interface ClientOptions {
  /** A service key, which stays on a server, or a client key, which a web page may hold. */
  key: string;
  /** Where the API is. The public one when absent or empty, as a variable with nothing after its `=` is. */
  url?: string | undefined;
  /** Milliseconds before one try is given up. 10 seconds unless you say otherwise. */
  timeout?: number | undefined;
  /** How many times to try again after an outage or a `429`. 2 unless you say otherwise. */
  retries?: number | undefined;
  /** The longest to wait before trying again, in milliseconds. A `429` that asks for longer is not waited for. */
  longestWait?: number | undefined;
  /** A `fetch` of your own, for a proxy, a cache or a test. */
  fetch?: typeof fetch | undefined;
  /** Sent with every request, such as `{ cache: "no-store" }`. */
  request?: Omit<RequestInit, "method" | "body" | "headers" | "signal"> | undefined;
}

export interface CallOptions {
  /** What fills `:id`, `:field` in the route. */
  path?: { readonly [name: string]: string | number } | undefined;
  headers?: { readonly [name: string]: string } | undefined;
  signal?: AbortSignal | undefined;
}

export interface Client {
  readonly url: string;
  /** Call a route by its method and path, as the reference writes it: `call("POST /v1/search", { query })`. */
  call<R extends Route, T extends object = V1.Document>(route: R, ask?: Ask<R> | WithRecords<R, T>, options?: CallOptions): Promise<Reply<R>>;
}

/** What went wrong, said once: `code` to branch on, `message` to read. */
export class IntentSearchError extends Error {
  override readonly name = "IntentSearchError";
  /** The HTTP status, or 0 when no reply came. */
  readonly status: number;
  readonly code: V1.ErrorCode | "network" | "timeout" | (string & {});
  /** Names the request, for a question to support. */
  readonly requestId: string | null;
  /** Seconds to wait, when the API said so. */
  readonly retryAfter: number | null;

  constructor(message: string, about: { status: number; code: string; requestId?: string | null; retryAfter?: number | null; cause?: unknown }) {
    super(message, about.cause === undefined ? undefined : { cause: about.cause });
    this.status = about.status;
    this.code = about.code;
    this.requestId = about.requestId ?? null;
    this.retryAfter = about.retryAfter ?? null;
  }

  /**
   * Whether waiting may help: an outage, a rate limit, a plan's quota. The rest,
   * a wrong key or a field that does not exist, is for a developer to fix.
   */
  get temporary(): boolean {
    return this.status === 0 || this.status === 402 || this.status === 408 || this.status === 429 || this.status >= 500;
  }
}

const AGAIN = new Set([0, 408, 429, 500, 502, 503, 504]);

/**
 * Every route may be sent twice: a record with an id already there replaces it,
 * an event keeps its `event_id`, and a sync sends what is still waiting. So a
 * request that got no answer is sent again without asking which one it was.
 */
export function createClient(options: ClientOptions): Client {
  const url = (options.url || API_URL).replace(/\/+$/, "");
  const { timeout = 10_000, retries = 2, longestWait = 5_000 } = options;
  if (!options.key) throw new Error("no key: create one in the console and put it in the environment");

  async function once(route: Route, ask: unknown, { path = {}, headers, signal }: CallOptions): Promise<unknown> {
    const [method, template] = route.split(" ") as [string, string];
    let at = url + template.replace(/:(\w+)/g, (_, name: string) => {
      const value = path[name];
      if (value === undefined || value === "") throw new Error(`${route} needs "${name}"`);
      return encodeURIComponent(String(value));
    });
    const inUrl = method === "GET" || method === "DELETE";
    if (inUrl && ask !== undefined) {
      const query = new URLSearchParams();
      for (const [name, value] of Object.entries(ask as object)) if (value !== undefined) query.set(name, String(value));
      if (query.size > 0) at += `?${query}`;
    }
    const limit = AbortSignal.timeout(timeout);
    let response: Response;
    let body: unknown;
    try {
      response = await (options.fetch ?? fetch)(at, {
        ...options.request,
        method,
        headers: {
          authorization: `Bearer ${options.key}`,
          ...(inUrl ? {} : { "content-type": "application/json" }),
          ...headers,
        },
        signal: signal ? AbortSignal.any([signal, limit]) : limit,
        ...(inUrl ? {} : { body: JSON.stringify(ask ?? {}) }),
      });
      const text = await response.text();
      try {
        body = JSON.parse(text);
      } catch {
        body = null;
      }
    } catch (cause) {
      if (signal?.aborted) throw cause;
      if (limit.aborted) throw new IntentSearchError(`no answer from ${url} in ${timeout} ms`, { status: 0, code: "timeout", cause });
      throw new IntentSearchError(`could not reach ${url}`, { status: 0, code: "network", cause });
    }
    if (response.ok && body !== null) return body;
    const refused = (body ?? {}) as Partial<V1.ErrorReply>;
    const after = Number(response.headers.get("retry-after") ?? Number.NaN);
    throw new IntentSearchError(refused.error ?? `${url} answered ${response.status}`, {
      // A 200 that is not JSON did not come from the API: a proxy or a captive portal wrote it.
      status: response.ok ? 502 : response.status,
      code: refused.code ?? "unavailable",
      requestId: refused.request_id ?? response.headers.get("x-request-id"),
      retryAfter: Number.isFinite(after) ? after : null,
    });
  }

  return {
    url,
    async call(route, ask, how = {}) {
      for (let tried = 0; ; tried++) {
        try {
          return (await once(route, ask, how)) as never;
        } catch (error) {
          if (!(error instanceof IntentSearchError) || !AGAIN.has(error.status) || tried >= retries) throw error;
          // Doubling, and never at the same moment as everybody else who was refused.
          const wait = error.retryAfter === null ? Math.min(200 * 2 ** tried, longestWait) * (0.5 + Math.random() / 2) : error.retryAfter * 1000;
          if (wait > longestWait) throw error;
          await pause(wait, how.signal);
        }
      }
    },
  };
}

function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    if (signal?.aborted) stop();
    else signal?.addEventListener("abort", stop, { once: true });
  });
}
