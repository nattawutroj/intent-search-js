/** The account this machine is logged in to: where its login is kept, and what it may ask for. */
import { readFileSync } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

/** Something the person can act on, printed without a stack. */
export class LoginError extends Error {}

export interface Dataset {
  id: string;
  name: string;
  records: number;
}

export interface Datasets {
  account: { email: string };
  /** The newest first. */
  datasets: Dataset[];
  /** There are more than are listed here. */
  more: boolean;
  /** How many the plan allows, or `null` for any number. */
  limit: number | null;
}

/** One thing the plan counts, and how near its end it is. */
export interface Counted {
  name: string;
  used: number;
  /** `null` for any number. */
  limit: number | null;
  state: "ok" | "near" | "over";
}

export interface Usage {
  plan: string;
  /** The day the month's numbers start again. */
  resets_on: string;
  holds: Counted[];
  month: Counted[];
}

export interface Keys {
  dataset: { id: string; name: string };
  service_key: string;
  client_key: string;
}

/**
 * Beside the settings of other tools, and in no project: a login opens every
 * dataset of the account, and a project's folder is what gets committed.
 */
export function loginFile(): string {
  const settings =
    process.platform === "win32"
      ? process.env.APPDATA || path.join(homedir(), "AppData", "Roaming")
      : process.env.XDG_CONFIG_HOME || path.join(homedir(), ".config");
  return path.join(settings, "intent-search", "login.json");
}

/** By the API's address, so that a login for one is never sent to another. */
function logins(): { [api: string]: string } {
  try {
    const kept: unknown = JSON.parse(readFileSync(loginFile(), "utf8"));
    return typeof kept === "object" && kept !== null ? (kept as { [api: string]: string }) : {};
  } catch {
    // Not there yet, or not something this wrote. Logging in writes it again.
    return {};
  }
}

export const tokenFor = (api: string): string | undefined => logins()[api];

export async function keepToken(api: string, token: string | null): Promise<void> {
  const { [api]: _old, ...others } = logins();
  const now = token === null ? others : { ...others, [api]: token };
  const file = loginFile();
  if (Object.keys(now).length === 0) return rm(file, { force: true });
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  // Written beside it and moved, so a run that is stopped leaves the old one whole.
  const next = `${file}.${process.pid}`;
  await writeFile(next, `${JSON.stringify(now, null, 2)}\n`, { mode: 0o600 });
  await rename(next, file);
}

/** One request, with the API's own sentence when it says no. */
export async function request<T>(method: string, url: string, { token, body }: { token?: string; body?: unknown } = {}): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: {
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(20_000),
  });
  const reply = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (response.ok && reply !== null) return reply;
  // Worth asking again: too often, or a server that is being started again.
  if (response.status === 429 || response.status >= 500) throw new Error(reply?.error ?? `status ${response.status}`);
  throw Object.assign(new LoginError(reply?.error ?? `${url} answered ${response.status}`), { status: response.status });
}

export interface Account {
  datasets(): Promise<Datasets>;
  usage(): Promise<Usage>;
  create(name: string): Promise<Dataset>;
  keys(id: string): Promise<Keys>;
  /** For good. The name goes with it, and the API refuses another. */
  remove(dataset: Dataset): Promise<void>;
  logOut(): Promise<void>;
}

/** What this machine may do at that address, or `null` when it is not logged in there. */
export function accountAt(api: string): Account | null {
  const token = tokenFor(api);
  if (token === undefined) return null;
  const ask = async <T>(method: string, where: string, body?: unknown): Promise<T> => {
    try {
      return await request<T>(method, `${api}/cli${where}`, { token, body });
    } catch (error) {
      if (error instanceof LoginError) {
        if ((error as { status?: number }).status !== 401) throw error;
        await keepToken(api, null);
        throw new LoginError("This login has ended. Log in again: npx intent-search login");
      }
      throw new LoginError(`${api} did not answer: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const of = (id: string) => `/datasets/${encodeURIComponent(id)}`;
  return {
    datasets: () => ask("GET", "/datasets"),
    usage: () => ask("GET", "/usage"),
    create: (name) => ask("POST", "/datasets", { name }),
    keys: (id) => ask("POST", `${of(id)}/keys`, {}),
    remove: async ({ id, name }) => void (await ask("DELETE", of(id), { name })),
    logOut: async () => {
      // Here whatever the answer is: a login that ended already is what was asked for.
      await ask("POST", "/logout", {}).finally(() => keepToken(api, null));
    },
  };
}
