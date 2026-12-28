#!/usr/bin/env node
/** `npx intent-search`: the account's datasets, a schema and the records, from a terminal. */
import { existsSync, readFileSync } from "node:fs";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { parseArgs, parseEnv } from "node:util";
import { API_URL, compare, createClient, IntentSearchError, pull, push, sync, type Client, type PushReport, type Schema, type Source } from "@intent-search/core";
import { createJiti } from "jiti";
import { accountAt, LoginError, type Account, type Counted, type Dataset, type Datasets } from "./account.js";
import { CLIENT_KEY, SERVICE_KEY, writeKeys } from "./env.js";
import { login } from "./login.js";
import { AGENTS_MARK, agentsBlock, eventsRoute, starterFiles } from "./starter.js";

const HELP = `intent-search: send your schema and your records

  login             log this machine in to your account, in the browser. Then asks which
                    dataset this folder is for, and writes its two keys in .env.local
  link [name]       the same question, for another folder or another dataset
  datasets          list your datasets
  datasets create <name>
  datasets delete <name>
                    for good, with its records and its keys. Asks you to type its name
  usage             your plan, and how much of it is used
  logout            log this machine out

  init              write search/ with a schema, a source, filters and both sides of the search,
                    and the route that takes the events of your pages. Asks before it
                    adds a note for coding agents to AGENTS.md
  push              make the dataset what search/schema.ts says
  sync              send every record search/source.ts reads; unchanged ones are not counted
  pull              write the schema of a dataset that is there already
  check             compare the dataset with your files, and say what is missing

  --dir <path>      where the files are (search, or src/search)
  --yes             do not ask before a change
  --no-open         login: print the link, and do not open the browser
  --confirm <name>  datasets delete: the dataset's name, for a script that cannot type it
  --dry-run         push: say what would change, and change nothing
  --delete          sync: also remove the records your source no longer has. Says how many,
                    and asks
  --force           sync --delete: even when that is more than half of them;
                    init, pull: write over files that are there

The key is ${SERVICE_KEY}, read from .env.local or .env`;

class Stop extends Error {}

const cwd = process.cwd();
const say = (line = "") => console.log(line);
const n = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

function loadEnv(): void {
  for (const name of [".env.local", ".env"]) {
    const file = path.join(cwd, name);
    if (!existsSync(file)) continue;
    // What the shell says comes first, then .env.local, then .env: the order Next.js reads them in.
    for (const [key, value] of Object.entries(parseEnv(readFileSync(file, "utf8")))) process.env[key] ??= value;
  }
}

const address = () => process.env.INTENT_SEARCH_URL || process.env.NEXT_PUBLIC_INTENT_SEARCH_URL;
const apiAddress = () => (address() || API_URL).replace(/\/+$/, "");

function connect(): Client {
  const key = process.env[SERVICE_KEY];
  if (!key) throw new Stop(`${SERVICE_KEY} is not set. Put it in .env.local with: npx intent-search login`);
  return createClient({
    key,
    url: address(),
    // A script can wait where a page cannot.
    timeout: 120_000,
    retries: 6,
    longestWait: 30_000,
  });
}

const folder = (dir: string | undefined) => dir ?? (existsSync(path.join(cwd, "src")) ? "src/search" : "search");

/** One of the app's own TypeScript files, run as it is. */
async function load(dir: string, name: string): Promise<{ [exported: string]: unknown }> {
  const file = path.join(cwd, dir, `${name}.ts`);
  if (!existsSync(file)) throw new Stop(`there is no ${path.join(dir, name)}.ts. \`npx intent-search init\` writes one, and --dir says where yours is`);
  const tsconfig = path.join(cwd, "tsconfig.json");
  const jiti = createJiti(path.join(cwd, "index.js"), {
    // A source often imports the app's own database module, which says it is for the server. So is this.
    alias: { "server-only": fileURLToPath(new URL("./empty.js", import.meta.url)) },
    ...(existsSync(tsconfig) ? { tsconfigPaths: tsconfig } : {}),
  });
  return (await jiti.import(file)) as { [exported: string]: unknown };
}

const isSchema = (value: unknown): value is Schema => typeof value === "object" && value !== null && "fields" in value && "options" in value;
const isSource = (value: unknown): value is Source => typeof value === "object" && value !== null && "schema" in value && "read" in value;

async function theSchema(dir: string): Promise<Schema> {
  const found = Object.values(await load(dir, "schema")).filter(isSchema);
  if (found.length !== 1) throw new Stop(`${dir}/schema.ts exports ${found.length === 0 ? "no schema" : "more than one schema"}; export one made by defineSchema`);
  return found[0]!;
}

async function theSource(dir: string): Promise<Source> {
  const found = [...new Set(Object.values(await load(dir, "source")).filter(isSource))];
  if (found.length !== 1) throw new Stop(`${dir}/source.ts exports ${found.length === 0 ? "no source" : "more than one source"}; export one made by defineSource`);
  return found[0]!;
}

/** Whether somebody is there to answer. */
const somebody = () => process.stdin.isTTY === true;

async function typed(question: string): Promise<string> {
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await ask.question(question);
  ask.close();
  return answer.trim();
}

async function agreed(question: string, yes: boolean): Promise<boolean> {
  if (yes) return true;
  if (!somebody()) throw new Stop(`${question} Run it again with --yes to go on`);
  return /^y(es)?$/i.test(await typed(`${question} (y/N) `));
}

// -- the account's datasets -----------------------------------------------------------

function theAccount(): Account {
  const account = accountAt(apiAddress());
  if (account === null) throw new Stop("This machine is not logged in. Run: npx intent-search login");
  return account;
}

/** A name as it is typed after a command. */
const word = (name: string) => (/^[\w.-]+$/.test(name) ? name : JSON.stringify(name));

/** One line for each, with its id: two may have one name, and a script can use either. */
function table(datasets: readonly Dataset[], numbered = false): string[] {
  const counts = datasets.map(({ records }) => (records === 0 ? "empty" : n(records, "record")));
  const wide = Math.max(...datasets.map(({ name }) => name.length));
  const far = Math.max(...counts.map((count) => count.length));
  return datasets.map(({ id, name }, at) => `  ${numbered ? `${at + 1}. `.padStart(4) : ""}${name.padEnd(wide)}  ${counts[at]!.padStart(far)}  ${id}`);
}

const COUNTED: { [name: string]: string } = {
  records: "records held",
  vector_searches: "searches by meaning",
  documents_written: "records written",
};

/** One line for each thing the plan counts. A name this version has not met is written as it came. */
function counted(rows: readonly Counted[]): string[] {
  const lines = rows.map(({ name, used, limit, state }) => [
    COUNTED[name] ?? name.replaceAll("_", " "),
    used.toLocaleString("en-US"),
    limit === null ? "no limit" : `of ${limit.toLocaleString("en-US")}`,
    // A plan without it is not one that has run out of it.
    limit === 0 ? "not in this plan" : state === "over" ? "used up" : state === "near" ? "nearly used up" : "",
  ]);
  const wide = [0, 1, 2].map((at) => Math.max(...lines.map((line) => line[at]!.length)));
  return lines.map(([name, used, of, said]) => `  ${name!.padEnd(wide[0]!)}  ${used!.padStart(wide[1]!)} ${of!.padEnd(wide[2]!)}  ${said}`.trimEnd());
}

/** The one somebody named, by its id or by its name as it is written. */
function named({ datasets, more }: Datasets, asked: string): Dataset {
  const byId = datasets.find(({ id }) => id === asked);
  if (byId) return byId;
  const found = datasets.filter(({ name }) => name === asked);
  if (found.length === 1) return found[0]!;
  if (found.length > 1) throw new Stop(`More than one dataset is called "${asked}". Use the id of one:\n${table(found).join("\n")}`);
  if (datasets.length === 0) throw new Stop("You have no dataset yet. Make one: npx intent-search datasets create <name>");
  throw new Stop(`You have no dataset called "${asked}"${more ? ` among your newest ${datasets.length}` : ""}. There is:\n${table(datasets).join("\n")}`);
}

/** What a new dataset is called unless somebody says otherwise: the package's name without its scope, or the folder's. */
function projectName(): string {
  let name: unknown;
  try {
    name = (JSON.parse(readFileSync(path.join(cwd, "package.json"), "utf8")) as { name?: unknown }).name;
  } catch {
    // No package.json, or one that cannot be read. The folder has a name too.
  }
  return (typeof name === "string" && name !== "" ? name.replace(/^@[^/]+\//, "") : path.basename(cwd)).slice(0, 80);
}

/** The one somebody picks from a list, or a new one. `null` when nobody is there to pick. */
async function picked(account: Account, { datasets, limit }: Datasets): Promise<Dataset | null> {
  // What a new account starts with. One that holds records is never chosen for anybody.
  if (datasets.length === 1 && datasets[0]!.records === 0) return datasets[0]!;
  if (!somebody()) return null;
  const room = limit === null || datasets.length < limit;
  let at = datasets.length;
  if (datasets.length > 0) {
    say("Which dataset is this folder for?");
    for (const line of table(datasets, true)) say(line);
    if (room) say(`  ${`${at + 1}. `.padStart(4)}New dataset`);
    const last = room ? at + 1 : at;
    for (at = -1; at < 0; ) {
      const answer = await typed("> ");
      if (/^\d+$/.test(answer) && Number(answer) >= 1 && Number(answer) <= last) at = Number(answer) - 1;
      else say(`A number from 1 to ${last}`);
    }
  }
  if (at < datasets.length) return datasets[at]!;
  const name = projectName();
  return account.create((await typed(`${datasets.length === 0 ? "You have no dataset yet. A name for your first" : "Its name"} (${name}): `)) || name);
}

/** This folder, given the keys of a dataset. Says what to run where nobody is there to choose. */
async function linked(account: Account, list: Datasets, name: string | undefined): Promise<boolean> {
  const dataset = name === undefined ? await picked(account, list) : named(list, name);
  if (dataset === null) {
    say(list.datasets.length === 0 ? "You have no dataset yet. Make one: npx intent-search datasets create <name>" : "Say which dataset this folder is for: npx intent-search link <name>");
    for (const line of list.datasets.length === 0 ? [] : table(list.datasets)) say(line);
    return false;
  }
  await writeKeys(cwd, await account.keys(dataset.id), say);
  return true;
}

/** Asks for the name again, because nothing brings it back. */
async function deleted(account: Account, dataset: Dataset, confirm: string | undefined): Promise<void> {
  const what = `"${dataset.name}"${dataset.records === 0 ? "" : ` and its ${n(dataset.records, "record")}`}`;
  if (confirm === undefined && !somebody()) {
    throw new Stop(`This would delete ${what}, for good. Run it again with --confirm ${word(dataset.name)} to go on`);
  }
  if (confirm === undefined) say(`This deletes ${what}, for good. Apps that use its keys stop working.`);
  if ((confirm ?? (await typed("Type the name to delete it: "))) !== dataset.name) {
    throw new Stop(`That is not its name, which is "${dataset.name}". Nothing was deleted`);
  }
  await account.remove(dataset);
  say(`Deleted "${dataset.name}"`);
}

/** Whether the app has the package the starter files import. The command also comes without it, as `intent-search`. */
function hasPackage(): boolean {
  try {
    createRequire(path.join(cwd, "index.js")).resolve("@intent-search/nextjs/package.json");
    return true;
  } catch {
    return false;
  }
}

/** A file of the app's own, so it is asked about, and left alone where nobody can answer. */
async function tellAgents(yes: boolean): Promise<void> {
  const name = ["AGENTS.md", "CLAUDE.md"].find((one) => existsSync(path.join(cwd, one))) ?? "AGENTS.md";
  const file = path.join(cwd, name);
  const had = existsSync(file) ? readFileSync(file, "utf8") : "";
  if (had.includes(AGENTS_MARK)) return;
  if (!yes && !process.stdin.isTTY) return say(`  no note for coding agents in ${name}. With --yes, init adds one that says where the manual is`);
  if (!(await agreed(`Tell coding agents where the manual is, in ${name}?`, yes))) return;
  await appendFile(file, (had === "" ? "" : had.endsWith("\n") ? "\n" : "\n\n") + agentsBlock);
  say(`  ${name}`);
}

function describe(plan: PushReport): string[] {
  const uses = (field: NonNullable<PushReport["fields"][number]["to"]>) =>
    [field.type, field.search ? (field.search.weight === 1 ? "search" : `search (weight ${field.search.weight})`) : "", field.meaning ? "meaning" : "", field.filter ? "filter" : "", field.sort ? "sort" : ""].filter(Boolean).join(" ");
  return [
    ...plan.fields.map(({ field, from, to }) =>
      from === null ? `  + ${field}  ${uses(to!)}` : to === null ? `  - ${field}  no longer searched, still returned` : `  ~ ${field}  ${uses(from)}  ->  ${uses(to)}`,
    ),
    ...(plan.id === null ? [] : [`  ~ the id is "${plan.id.to}", not "${plan.id.from}"`]),
    ...plan.settings.map((name) => `  ~ ${name}`),
  ];
}

async function main(): Promise<void> {
  const { values: flags, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      dir: { type: "string" },
      yes: { type: "boolean", short: "y", default: false },
      "no-open": { type: "boolean", default: false },
      confirm: { type: "string" },
      "dry-run": { type: "boolean", default: false },
      delete: { type: "boolean", default: false },
      force: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const [command, ...rest] = positionals;
  if (flags.help || command === undefined) return say(HELP);
  // Read before the files are: what the shell says would hide what login writes.
  const inShell = [SERVICE_KEY, CLIENT_KEY].filter((name) => process.env[name]);
  loadEnv();
  const dir = folder(flags.dir);

  switch (command) {
    case "login":
    case "link": {
      let list: Datasets | null = null;
      if (command === "link") list = await theAccount().datasets();
      else {
        // A login that has ended is logged in again, which is what was asked for.
        list = (await accountAt(apiAddress())?.datasets().catch((error: unknown) => {
          if (accountAt(apiAddress()) !== null) throw error;
          return null;
        })) ?? null;
        const before = list !== null;
        if (list === null) {
          await login({
            api: apiAddress(),
            // Nobody is in front of a build, and over SSH the browser is on another machine.
            open: !flags["no-open"] && !process.env.CI && !process.env.SSH_CONNECTION,
            say,
          });
          list = await theAccount().datasets();
          say();
        }
        say(`Logged in as ${list.account.email}${before ? " already. For another account, run npx intent-search logout first" : ""}`);
        if (process.env[SERVICE_KEY] && !flags.yes) return say("This folder has a service key already. For another dataset's keys: npx intent-search link");
        if (!existsSync(path.join(cwd, "package.json"))) return say("Next, in your app's folder: npx intent-search link");
        say();
      }
      if (process.env[SERVICE_KEY] && !(await agreed("This folder has a service key already. Put another dataset's keys in its place?", flags.yes))) return say("Nothing changed");
      if (!(await linked(theAccount(), list, command === "link" ? rest.join(" ") || undefined : undefined))) {
        // Logged in, which is what `login` was for. `link` did nothing.
        if (command === "link") process.exitCode = 1;
        return;
      }
      if (inShell.length > 0) say(`  ! ${inShell.join(" and ")} ${inShell.length === 1 ? "is" : "are"} also set in your shell, which comes before .env.local`);
      say(`Next: npx intent-search ${existsSync(path.join(cwd, dir, "schema.ts")) ? "push" : "init"}`);
      return;
    }
    case "logout": {
      await theAccount().logOut();
      return say("Logged out. Keys in your apps' .env.local go on working");
    }
    case "usage": {
      const { plan, resets_on, holds, month } = await theAccount().usage();
      say(`${plan} plan`);
      for (const line of counted(holds)) say(line);
      say(`This month, until ${resets_on}`);
      for (const line of counted(month)) say(line);
      return;
    }
    case "datasets": {
      const account = theAccount();
      const [what, ...words] = rest;
      const name = words.join(" ");
      if (what === undefined) {
        const { account: who, datasets, limit, more } = await account.datasets();
        say(`${who.email}, ${n(datasets.length, "dataset")}${more ? " and more" : ""}${limit === null ? "" : ` of ${limit}`}`);
        for (const line of datasets.length === 0 ? [] : table(datasets)) say(line);
        return;
      }
      if ((what !== "create" && what !== "delete") || name === "") throw new Stop("npx intent-search datasets, datasets create <name>, or datasets delete <name>");
      if (what === "delete") return deleted(account, named(await account.datasets(), name), flags.confirm);
      const made = await account.create(name);
      return say(`Made "${made.name}". For its keys in this folder: npx intent-search link ${word(made.id)}`);
    }
    case "init": {
      const app = existsSync(path.join(cwd, "src")) ? "src/app" : "app";
      const route = path.join(app, "api/intent-search/route.ts");
      const files = Object.entries(starterFiles).map(([name, text]) => [path.join(dir, name), text] as const);
      // By its path and not by `@/`, which not every app has.
      const toSearch = path.relative(path.dirname(route), dir).split(path.sep).join("/");
      for (const [file, text] of [...files, [route, eventsRoute(toSearch)] as const]) {
        if (existsSync(path.join(cwd, file)) && !flags.force) {
          say(`  ${file} is there already, left as it is`);
          continue;
        }
        await mkdir(path.dirname(path.join(cwd, file)), { recursive: true });
        await writeFile(path.join(cwd, file), text);
        say(`  ${file}`);
      }
      await tellAgents(flags.yes);
      say();
      say("Next:");
      const steps = [
        ...(hasPackage() ? [] : ["npm install @intent-search/nextjs, which these files import"]),
        ...(process.env[SERVICE_KEY] && process.env[CLIENT_KEY] ? [] : ["npx intent-search login, which writes a dataset's two keys in .env.local"]),
        `describe your records in ${dir}/schema.ts and read them in ${dir}/source.ts`,
        "npx intent-search push, then npx intent-search sync",
      ];
      steps.forEach((step, at) => say(`  ${at + 1}. ${step}`));
      return;
    }
    case "push": {
      const client = connect();
      const schema = await theSchema(dir);
      const plan = await compare(client, schema);
      const lines = describe(plan);
      if (lines.length === 0) return say("The dataset is what the schema says. Nothing to change");
      for (const line of lines) say(line);
      if (plan.reindex && plan.records > 0) say(`  ${n(plan.records, "record")} will be indexed again. Searches go on meanwhile`);
      if (flags["dry-run"]) return;
      // A new dataset has nothing to lose, so it is not asked about.
      if (plan.records > 0 && !(await agreed("Change the dataset?", flags.yes))) return say("Nothing changed");
      await push(client, schema);
      return say(plan.records === 0 ? "Done. Send the records with: npx intent-search sync" : "Done");
    }
    case "sync": {
      // Before anything is sent, and not at the end of a long run.
      if (flags.delete && !flags.yes && !somebody()) throw new Stop("sync --delete removes records. Run it again with --yes to go on");
      let refused = false;
      const client = connect();
      const source = await theSource(dir);
      const differs = describe(await compare(client, source.schema)).length > 0;
      const started = Date.now();
      const report = await sync(client, source, {
        delete:
          flags.delete &&
          (async (missing) => {
            if (process.stdout.isTTY) process.stdout.write("\r\x1b[K");
            const yes = await agreed(`Remove ${n(missing, "record")} that ${missing === 1 ? "is" : "are"} not in your source?`, flags.yes);
            refused = !yes;
            return yes;
          }),
        force: flags.force,
        onProgress: ({ step, read }) => {
          if (process.stdout.isTTY) process.stdout.write(`\r\x1b[K  ${step} ${n(read, "record")}`);
        },
      });
      if (process.stdout.isTTY) process.stdout.write("\r\x1b[K");
      if (report.records === 0) throw new Stop(`${dir}/source.ts read no records, so nothing was sent`);
      say(`${n(report.records, "record")} read, ${report.changed.toLocaleString("en-US")} new or changed, in ${((Date.now() - started) / 1000).toFixed(1)} s`);
      if (report.repeated > 0) say(`  ${n(report.repeated, "record")} had an id that came before; the last one of each was kept`);
      for (const { field, count } of report.misfits) say(`  ${field}: ${n(count, "value")} not of the type in the schema, kept and not searchable`);
      // Said every time: a column added to a table later is sent by a source that spreads its rows.
      if (report.extra.length > 0) say(`  not in the schema, and readable by whoever searches: ${report.extra.join(", ")}`);
      if (report.deleted > 0) say(`  ${n(report.deleted, "record")} removed`);
      else if (refused) say("  Nothing was removed");
      else if (report.missing > 0) say(`  ${n(report.missing, "record")} in the dataset ${report.missing === 1 ? "is" : "are"} not in your source. Remove with: npx intent-search sync --delete`);
      if (differs) say("  The dataset is not what the schema says. Change it with: npx intent-search push");
      return;
    }
    case "pull": {
      const file = path.join(dir, "schema.ts");
      const text = await pull(connect());
      if (existsSync(path.join(cwd, file)) && !flags.force) {
        say(text);
        return console.error(`${file} is there already, so this was only printed. Write over it with --force`);
      }
      await mkdir(path.join(cwd, dir), { recursive: true });
      await writeFile(path.join(cwd, file), text);
      return say(`${file} written. Take "optional" off the fields every record has`);
    }
    case "check": {
      const client = connect();
      const schema = await theSchema(dir);
      const [plan, dataset, origins, vectors] = await Promise.all([
        compare(client, schema),
        client.call("GET /v1/schema"),
        client.call("GET /v1/origins"),
        client.call("GET /v1/vectors"),
      ]);
      const wrong: string[] = [];
      const lines = describe(plan);
      if (lines.length > 0) wrong.push(`the dataset is not what the schema says (npx intent-search push):\n${lines.join("\n")}`);
      if (dataset.documents.stored === 0) wrong.push("the dataset holds no records (npx intent-search sync)");
      if (dataset.documents.pending > 0) wrong.push(`${n(dataset.documents.pending, "change")} saved and not in search yet (npx intent-search sync)`);
      if (!process.env[CLIENT_KEY]) wrong.push(`${CLIENT_KEY} is not set, and useSuggest needs it (npx intent-search login)`);
      else if (origins.origins.length === 0) wrong.push('no website may use the client key yet; add "origins" to the schema, such as ["http://localhost:*", "https://shop.example.com"]');
      say(`  ${n(dataset.documents.stored, "record")}, ${n(dataset.fields.length, "field")}, search by meaning ${vectors.enabled ? (vectors.ready ? "on" : "being prepared") : "off"}`);
      if (wrong.length === 0) return say("Everything matches");
      for (const problem of wrong) say(`  ! ${problem}`);
      process.exitCode = 1;
      return;
    }
    default:
      throw new Stop(`there is no command "${command}"\n\n${HELP}`);
  }
}

main().catch((error: unknown) => {
  if (error instanceof Stop || error instanceof LoginError) console.error(error.message);
  else if (error instanceof IntentSearchError) console.error(`${error.message}${error.requestId ? `\n  ${error.code}, request ${error.requestId}` : ""}`);
  else if (error instanceof Error && error.name === "TooManyMissing") console.error(`${error.message.replace('sync with "force"', "run it again with --force")}`);
  else console.error(error);
  process.exitCode = 1;
});
