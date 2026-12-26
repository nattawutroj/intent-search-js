/** `npx intent-search login`: the two keys of a dataset, from the console into .env.local. */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { API_URL } from "@intent-search/core";

export const SERVICE_KEY = "INTENT_SEARCH_SERVICE_KEY";
export const CLIENT_KEY = "NEXT_PUBLIC_INTENT_SEARCH_CLIENT_KEY";

interface Started {
  device_code: string;
  user_code: string;
  verify_url: string;
  expires_in: number;
  interval: number;
}

type Answer =
  | { status: "pending" | "denied" | "expired" }
  | { status: "approved"; dataset: { id: string; name: string }; service_key: string; client_key: string };

/** Something the person can act on, printed without a stack. */
export class LoginError extends Error {}

/**
 * The text of an env file with these values in it. Every other line stays as
 * it is. A name that is there twice is left once, since the last one would win.
 */
export function withValues(text: string, values: { readonly [name: string]: string }): string {
  const missing = new Map(Object.entries(values));
  const lines = text.split("\n").flatMap((line) => {
    const name = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line)?.[1];
    if (name === undefined || !(name in values)) return [line];
    const value = missing.get(name);
    missing.delete(name);
    return value === undefined ? [] : [`${name}=${value}${line.endsWith("\r") ? "\r" : ""}`];
  });
  const kept = lines.join("\n");
  const added = [...missing].map(([name, value]) => `${name}=${value}\n`).join("");
  return kept + (added !== "" && kept !== "" && !kept.endsWith("\n") ? "\n" : "") + added;
}

/** What the console calls the terminal: the package's name without its scope, or the folder's. */
function projectName(cwd: string): string {
  let name: unknown;
  try {
    name = (JSON.parse(readFileSync(path.join(cwd, "package.json"), "utf8")) as { name?: unknown }).name;
  } catch {
    // No package.json, or one that cannot be read. The folder has a name too.
  }
  return (typeof name === "string" && name !== "" ? name.replace(/^@[^/]+\//, "") : path.basename(cwd)).slice(0, 80);
}

/** Opens a page in the browser. Whether one opened cannot be known, so the link is printed as well. */
function openPage(url: string): void {
  // The address came from the network, and goes to the system as something to open.
  if (!/^https?:\/\//.test(url)) return;
  const [command, args] =
    process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", url]] : ["xdg-open", [url]];
  const child = spawn(command as string, args as string[], { stdio: "ignore", detached: true });
  child.on("error", () => {});
  child.unref();
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const reply = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (response.ok && reply !== null) return reply;
  // Worth asking again: too often, or a server that is being started again.
  if (response.status === 429 || response.status >= 500) throw new Error(reply?.error ?? `status ${response.status}`);
  throw new LoginError(reply?.error ?? `${url} answered ${response.status}`);
}

export interface LoginOptions {
  cwd: string;
  /** The API's address. Default: intent-search's own. */
  url?: string | undefined;
  /** Open the browser as well as printing the link. */
  open: boolean;
  say: (line?: string) => void;
}

/** Asks for the keys, waits for the answer in the console, and writes them. */
export async function login({ cwd, url, open, say }: LoginOptions): Promise<void> {
  const api = `${(url || API_URL).replace(/\/+$/, "")}/cli/login`;
  let started: Started;
  try {
    started = await post<Started>(api, { project: projectName(cwd) });
  } catch (error) {
    if (error instanceof LoginError) throw error;
    throw new LoginError(`${api} could not be reached: ${error instanceof Error ? error.message : String(error)}`);
  }
  say("Open this page, check that it shows the same code, and choose a dataset:");
  say();
  say(`  ${started.user_code}`);
  say(`  ${started.verify_url}`);
  say();
  say(`Waiting for your answer, for ${Math.round(started.expires_in / 60)} minutes at most`);
  if (open) openPage(started.verify_url);

  const until = Date.now() + started.expires_in * 1000;
  let answer: Answer = { status: "pending" };
  while (answer.status === "pending" && Date.now() < until) {
    await new Promise((done) => setTimeout(done, started.interval * 1000));
    try {
      answer = await post<Answer>(`${api}/wait`, { device_code: started.device_code });
    } catch (error) {
      // A laptop that slept, a network that changed. The code is still good.
      if (error instanceof LoginError) throw error;
    }
  }
  if (answer.status === "denied") throw new LoginError("Cancelled in the console. Nothing was written");
  if (answer.status !== "approved") throw new LoginError("The code ran out. Run it again for a new one: npx intent-search login");

  const file = path.join(cwd, ".env.local");
  const had = existsSync(file) ? readFileSync(file, "utf8") : "";
  // Only for its owner when it is new: one of the two keys can delete the records.
  await writeFile(file, withValues(had, { [SERVICE_KEY]: answer.service_key, [CLIENT_KEY]: answer.client_key }), { mode: 0o600 });
  say();
  say(`Connected to "${answer.dataset.name}"`);
  say(`  .env.local has ${SERVICE_KEY} and ${CLIENT_KEY}`);
  // 1 is a git repository that does not ignore the file. 128 is no repository, and no git at all is null.
  if (spawnSync("git", ["check-ignore", "-q", ".env.local"], { cwd, stdio: "ignore" }).status === 1) {
    say("  ! git does not ignore .env.local. Add it to .gitignore before you commit: the service key can delete your records");
  }
}
