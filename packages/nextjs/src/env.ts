/** A dataset's two keys, in the file the app reads them from. */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { Keys } from "./account.js";

export const SERVICE_KEY = "INTENT_SEARCH_SERVICE_KEY";
export const CLIENT_KEY = "NEXT_PUBLIC_INTENT_SEARCH_CLIENT_KEY";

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

export async function writeKeys(cwd: string, keys: Keys, say: (line: string) => void): Promise<void> {
  const file = path.join(cwd, ".env.local");
  const had = existsSync(file) ? readFileSync(file, "utf8") : "";
  // Only for its owner when it is new: one of the two keys can delete the records.
  await writeFile(file, withValues(had, { [SERVICE_KEY]: keys.service_key, [CLIENT_KEY]: keys.client_key }), { mode: 0o600 });
  say(`.env.local has the two keys of "${keys.dataset.name}"`);
  // 1 is a git repository that does not ignore the file. 128 is no repository, and no git at all is null.
  if (spawnSync("git", ["check-ignore", "-q", ".env.local"], { cwd, stdio: "ignore" }).status === 1) {
    say("  ! git does not ignore .env.local. Add it to .gitignore before you commit: the service key can delete your records");
  }
}
