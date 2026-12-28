/** `npx intent-search login` and what comes with it, run as somebody runs it, against an API that is played here. */
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import path from "node:path";
import { withValues } from "../src/env.js";

const TOKEN = "nst_the_login_of_the_test";
const cli = path.join(import.meta.dir, "../dist/cli.js");

interface Dataset {
  id: string;
  name: string;
  records: number;
}

/** What the API says each time it is asked whether somebody answered, the last one for ever. */
let answers: unknown[] = [];
let asked: { method: string; path: string; token: string | null; body: { [name: string]: unknown } }[] = [];
let datasets: Dataset[] = [];
let limit: number | null = 3;
let loggedIn = false;

const api = Bun.serve({
  port: 0,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    const { method } = request;
    const body = (await request.json().catch(() => ({}))) as { [name: string]: unknown };
    const token = request.headers.get("authorization");
    asked.push({ method, path: pathname, token, body });
    if (pathname === "/cli/login") {
      return Response.json(
        { device_code: "the terminal's own", user_code: "WDJB-MJHT", verify_url: "https://console.example.test/connect?code=WDJB-MJHT", expires_in: 3, interval: 0.02 },
        { status: 201 },
      );
    }
    if (pathname === "/cli/login/wait") {
      const answer = answers.length > 1 ? answers.shift() : answers[0];
      if (answer instanceof Response) return answer.clone();
      if ((answer as { status: string }).status === "approved") loggedIn = true;
      return Response.json(answer);
    }
    if (token !== `Bearer ${TOKEN}` || !loggedIn) return Response.json({ error: "this terminal is not logged in" }, { status: 401 });
    if (pathname === "/cli/logout") {
      loggedIn = false;
      return Response.json({ logged_out: true });
    }
    if (pathname === "/cli/usage") {
      return Response.json({
        plan: "Starter",
        resets_on: "2027-01-28",
        holds: [{ name: "records", used: 1240, limit: 100_000, state: "ok" }],
        month: [
          { name: "searches", used: 90_000, limit: 100_000, state: "near" },
          { name: "reranks", used: 0, limit: 0, state: "over" },
          { name: "documents_written", used: 400_001, limit: 400_000, state: "over" },
          { name: "something_new", used: 5, limit: null, state: "ok" },
        ],
      });
    }
    if (pathname === "/cli/datasets" && method === "GET") return Response.json({ account: { email: "ops@example.test" }, datasets, more: false, limit });
    if (pathname === "/cli/datasets") {
      const made = { id: `made-${datasets.length + 1}`, name: body.name as string, records: 0 };
      datasets = [made, ...datasets];
      return Response.json(made, { status: 201 });
    }
    const one = datasets.find(({ id }) => pathname.startsWith(`/cli/datasets/${id}`));
    if (!one) return Response.json({ error: "no such dataset" }, { status: 404 });
    if (pathname.endsWith("/keys")) return Response.json({ dataset: { id: one.id, name: one.name }, service_key: `nsk_service_${one.id}`, client_key: `nsk_client_${one.id}` });
    if (method === "DELETE" && body.name === one.name) {
      datasets = datasets.filter((other) => other !== one);
      return Response.json({ deleted: one.id });
    }
    return Response.json({ error: "send the dataset's own name to confirm; nothing was deleted" }, { status: 422 });
  },
});

const approved = { status: "approved", account: { email: "ops@example.test" }, token: TOKEN };
const SHOP = { id: "shop", name: "Shop", records: 1240 };
const HELP = { id: "help", name: "Help pages", records: 0 };
const folders: string[] = [];
let cwd: string;
let settings: string;

const folder = () => {
  const made = mkdtempSync(path.join(tmpdir(), "intent-search-login-"));
  folders.push(made);
  return made;
};

beforeEach(() => {
  cwd = folder();
  settings = folder();
  writeFileSync(path.join(cwd, "package.json"), JSON.stringify({ name: "@acme/web-shop" }));
  asked = [];
  answers = [approved];
  datasets = [SHOP, HELP];
  limit = 3;
  loggedIn = false;
});

afterAll(async () => {
  await api.stop(true);
  for (const made of folders) rmSync(made, { recursive: true, force: true });
});

function env(more: { [name: string]: string } = {}): { [name: string]: string } {
  const { INTENT_SEARCH_SERVICE_KEY: _one, NEXT_PUBLIC_INTENT_SEARCH_CLIENT_KEY: _two, ...rest } = process.env as { [name: string]: string };
  return { ...rest, CI: "1", XDG_CONFIG_HOME: settings, APPDATA: settings, INTENT_SEARCH_URL: api.url.origin, ...more };
}

/** With nobody there to answer, as in a script. */
async function run(args: string[], more: { [name: string]: string } = {}) {
  const child = Bun.spawn(["node", cli, ...args], { cwd, env: env(more), stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  return { code: await child.exited, out, err };
}

/** In a terminal, with somebody who types each reply when the end of the screen is what it answers. */
async function typing(args: string[], replies: [question: string, reply: string][]) {
  let screen = "";
  let seen = 0;
  const left = [...replies];
  const child = Bun.spawn(["node", cli, ...args], {
    cwd,
    env: env({ TERM: "dumb" }),
    terminal: {
      cols: 200,
      rows: 50,
      data(terminal, bytes) {
        screen += new TextDecoder().decode(bytes);
        const [next] = left;
        if (next && screen.slice(seen).includes(next[0])) {
          seen = screen.length;
          left.shift();
          terminal.write(`${next[1]}\r`);
        }
      },
    },
  });
  const code = await child.exited;
  child.terminal?.close();
  expect(left).toEqual([]);
  return { code, screen };
}

const envFile = (dir = cwd) => readFileSync(path.join(dir, ".env.local"), "utf8");
const keysOf = (id: string) => `INTENT_SEARCH_SERVICE_KEY=nsk_service_${id}\nNEXT_PUBLIC_INTENT_SEARCH_CLIENT_KEY=nsk_client_${id}\n`;
const kept = () => path.join(settings, "intent-search/login.json");

describe("login", () => {
  test("shows the code and the page, waits, and keeps the login where no project is", async () => {
    answers = [{ status: "pending" }, new Response("starting again", { status: 502 }), { status: "pending" }, approved];
    const { code, out, err } = await run(["login"]);
    expect(err).toBe("");
    expect(code).toBe(0);
    expect(out).toContain("WDJB-MJHT");
    expect(out).toContain("https://console.example.test/connect?code=WDJB-MJHT");
    expect(out).toContain("Logged in as ops@example.test\n");
    expect(out).not.toContain(TOKEN);
    expect(JSON.parse(readFileSync(kept(), "utf8"))).toEqual({ [api.url.origin]: TOKEN });
    expect(statSync(kept()).mode & 0o777).toBe(0o600);
    expect(asked[0]).toMatchObject({ path: "/cli/login", token: null, body: { device: hostname().replace(/\.local$/i, "").slice(0, 80) } });
    expect(asked.slice(1, 5).every((one) => one.path === "/cli/login/wait" && one.body.device_code === "the terminal's own")).toBe(true);
  });

  test("with nobody to choose, says which datasets there are, and writes nothing", async () => {
    const { code, out } = await run(["login"]);
    expect(code).toBe(0);
    expect(out).toContain("npx intent-search link <name>");
    expect(out).toContain("  Shop        1,240 records  shop\n  Help pages          empty  help\n");
    expect(existsSync(path.join(cwd, ".env.local"))).toBe(false);
  });

  test("a new account's one empty dataset needs no choice", async () => {
    datasets = [HELP];
    const { code, out } = await run(["login"]);
    expect(code).toBe(0);
    expect(out).toContain('.env.local has the two keys of "Help pages"');
    expect(out).toContain("Next: npx intent-search init");
    expect(out).not.toContain("nsk_");
    expect(envFile()).toBe(keysOf("help"));
    expect(statSync(path.join(cwd, ".env.local")).mode & 0o777).toBe(0o600);
  });

  test("somebody picks one from the list, after a slip", async () => {
    const { code, screen } = await typing(["login"], [["> ", "9"], ["> ", "1"]]);
    expect(code).toBe(0);
    expect(screen).toContain("Which dataset is this folder for?");
    expect(screen).toContain("3. New dataset");
    expect(screen).toContain("A number from 1 to 3");
    expect(envFile()).toBe(keysOf("shop"));
  });

  test("or a new one, called what the project is called", async () => {
    const { code } = await typing(["login"], [["> ", "3"], ["Its name (web-shop): ", ""]]);
    expect(code).toBe(0);
    expect(datasets[0]).toMatchObject({ name: "web-shop" });
    expect(envFile()).toBe(keysOf("made-3"));
  });

  test("an account with none is asked for a name, and for nothing else", async () => {
    datasets = [];
    const { code } = await typing(["login"], [["You have no dataset yet. A name for your first (web-shop): ", "Winter sale"]]);
    expect(code).toBe(0);
    expect(datasets).toMatchObject([{ name: "Winter sale" }]);
    expect(envFile()).toBe(keysOf("made-1"));
  });

  test("offers no new one where the plan has no room", async () => {
    limit = 2;
    const { screen } = await typing(["login"], [["> ", "3"], ["> ", "2"]]);
    expect(screen).not.toContain("New dataset");
    expect(envFile()).toBe(keysOf("help"));
  });

  test("a second time opens no page, and leaves the keys that are there", async () => {
    await run(["login"]);
    writeFileSync(path.join(cwd, ".env.local"), "INTENT_SEARCH_SERVICE_KEY=nsk_mine\n");
    asked = [];
    const { code, out } = await run(["login"]);
    expect(code).toBe(0);
    expect(out).toContain("Logged in as ops@example.test already");
    expect(asked.map((one) => one.path)).toEqual(["/cli/datasets"]);
    expect(envFile()).toBe("INTENT_SEARCH_SERVICE_KEY=nsk_mine\n");
  });

  test("a login that has ended is asked for again", async () => {
    await run(["login"]);
    loggedIn = false;
    const { code, out } = await run(["login"]);
    expect(code).toBe(0);
    expect(out).toContain("WDJB-MJHT");
    expect(out).toContain("Logged in as ops@example.test\n");
  });

  test("outside a project, says where to go on", async () => {
    rmSync(path.join(cwd, "package.json"));
    datasets = [HELP];
    const { out } = await run(["login"]);
    expect(out).toContain("in your app's folder: npx intent-search link");
    expect(existsSync(path.join(cwd, ".env.local"))).toBe(false);
  });

  test("keeps nothing when the answer is no, and when nobody answers", async () => {
    answers = [{ status: "denied" }];
    const no = await run(["login"]);
    expect(no.code).toBe(1);
    expect(no.err).toContain("Cancelled in the console");

    answers = [{ status: "expired" }];
    const late = await run(["login"]);
    expect(late.code).toBe(1);
    expect(late.err).toContain("npx intent-search login");
    expect(existsSync(kept())).toBe(false);
  });

  test("says which address did not answer", async () => {
    const { code, err } = await run(["login"], { INTENT_SEARCH_URL: "http://127.0.0.1:9" });
    expect(code).toBe(1);
    expect(err).toContain("http://127.0.0.1:9/cli/login could not be reached");
  });

  test("is never sent to another address than the one it was made at", async () => {
    await run(["login"]);
    asked = [];
    // As a project's own .env could say.
    const other = await run(["datasets"], { INTENT_SEARCH_URL: `http://127.0.0.1:${api.port}` });
    expect(other.code).toBe(1);
    expect(other.err).toContain("npx intent-search login");
    expect(asked).toEqual([]);
  });
});

describe("link", () => {
  beforeEach(async () => void (await run(["login"])));

  test("takes a dataset by its name or its id", async () => {
    expect((await run(["link", "Help", "pages"])).code).toBe(0);
    expect(envFile()).toBe(keysOf("help"));
    rmSync(path.join(cwd, ".env.local"));
    expect((await run(["link", "shop"])).code).toBe(0);
    expect(envFile()).toBe(keysOf("shop"));
  });

  test("does not guess: a name that is not there, one that two have, and none", async () => {
    const no = await run(["link", "shpo"]);
    expect(no.code).toBe(1);
    expect(no.err).toContain('You have no dataset called "shpo"');
    expect(no.err).toContain("Help pages");

    datasets = [SHOP, { ...HELP, name: "Shop" }];
    const two = await run(["link", "Shop"]);
    expect(two.code).toBe(1);
    expect(two.err).toContain("Use the id of one");
    expect((await run(["link"])).code).toBe(1);
    expect(existsSync(path.join(cwd, ".env.local"))).toBe(false);
  });

  test("does not take the place of a key that is there without being told to", async () => {
    const before = "DATABASE_URL=postgres://here\nINTENT_SEARCH_SERVICE_KEY=nsk_old\n";
    writeFileSync(path.join(cwd, ".env.local"), before);
    const asks = await run(["link", "shop"]);
    expect(asks.code).toBe(1);
    expect(asks.err).toContain("--yes");
    expect(envFile()).toBe(before);
    expect((await run(["link", "shop", "--yes"])).code).toBe(0);
    expect(envFile()).toBe(`DATABASE_URL=postgres://here\n${keysOf("shop")}`);
  });

  test("says when git would commit the keys, and when the shell hides them", async () => {
    Bun.spawnSync(["git", "init", "-q"], { cwd });
    const open = await run(["link", "shop", "--yes"], { INTENT_SEARCH_SERVICE_KEY: "nsk_of_the_shell" });
    expect(open.out).toContain("git does not ignore .env.local");
    expect(open.out).toContain("INTENT_SEARCH_SERVICE_KEY is also set in your shell");
    writeFileSync(path.join(cwd, ".gitignore"), ".env*\n");
    const closed = await run(["link", "shop", "--yes"]);
    expect(closed.out).not.toContain("git does not ignore");
    expect(closed.out).not.toContain("your shell");
  });
});

test("usage says the plan and how much of it is gone", async () => {
  const no = await run(["usage"]);
  expect(no.code).toBe(1);
  expect(no.err).toContain("npx intent-search login");
  await run(["login"]);
  expect((await run(["usage"])).out).toBe(
    [
      "Starter plan",
      "  records held  1,240 of 100,000",
      "This month, until 2027-01-28",
      "  searches          90,000 of 100,000  nearly used up",
      "  reranks                0 of 0        not in this plan",
      "  records written  400,001 of 400,000  used up",
      "  something new          5 no limit",
      "",
    ].join("\n"),
  );
});

describe("datasets", () => {
  beforeEach(async () => void (await run(["login"])));

  test("lists them, and makes one", async () => {
    expect((await run(["datasets"])).out).toContain("ops@example.test, 2 datasets of 3\n");
    const made = await run(["datasets", "create", "Winter", "sale"]);
    expect(made.out).toContain('Made "Winter sale". For its keys in this folder: npx intent-search link made-3');
    expect((await run(["datasets", "remove", "shop"])).code).toBe(1);
  });

  test("deletes one only when its name is typed", async () => {
    const wrong = await typing(["datasets", "delete", "shop"], [["Type the name to delete it: ", "shop"]]);
    expect(wrong.code).toBe(1);
    expect(wrong.screen).toContain('This deletes "Shop" and its 1,240 records, for good.');
    expect(wrong.screen).toContain("Nothing was deleted");
    expect(datasets).toHaveLength(2);
    const right = await typing(["datasets", "delete", "shop"], [["Type the name to delete it: ", "Shop"]]);
    expect(right.code).toBe(0);
    expect(datasets).toEqual([HELP]);
  });

  test("and from a script only when the name is given again", async () => {
    const asks = await run(["datasets", "delete", "help"]);
    expect(asks.code).toBe(1);
    expect(asks.err).toContain('--confirm "Help pages"');
    // --yes answers questions that can be undone, and this is not one.
    expect((await run(["datasets", "delete", "help", "--yes"])).code).toBe(1);
    expect((await run(["datasets", "delete", "help", "--confirm", "help"])).code).toBe(1);
    expect(datasets).toHaveLength(2);
    expect((await run(["datasets", "delete", "help", "--confirm", "Help pages"])).code).toBe(0);
    expect(datasets).toEqual([SHOP]);
  });
});

test("logout ends the login on both sides, and the commands say so", async () => {
  await run(["login"]);
  expect((await run(["logout"])).out).toContain("Logged out");
  expect(loggedIn).toBe(false);
  expect(existsSync(kept())).toBe(false);
  for (const args of [["logout"], ["datasets"], ["link"]]) {
    const { code, err } = await run(args);
    expect(code).toBe(1);
    expect(err).toContain("npx intent-search login");
  }
});

test("a login that was ended in the console is forgotten here", async () => {
  await run(["login"]);
  loggedIn = false;
  const { code, err } = await run(["datasets"]);
  expect(code).toBe(1);
  expect(err).toContain("This login has ended");
  expect(existsSync(kept())).toBe(false);
});

describe("withValues", () => {
  const keys = { A_KEY: "new", B_KEY: "other" };

  test("changes the lines of those names and no others", () => {
    expect(withValues('# keys\nexport A_KEY="old"\nNOT_A_KEY=1\n\nB_KEY=\n', keys)).toBe("# keys\nA_KEY=new\nNOT_A_KEY=1\n\nB_KEY=other\n");
  });

  test("adds what is not there, on a line of its own", () => {
    expect(withValues("", keys)).toBe("A_KEY=new\nB_KEY=other\n");
    expect(withValues("X=1", keys)).toBe("X=1\nA_KEY=new\nB_KEY=other\n");
  });

  test("leaves a name that was there twice once, since the last would win", () => {
    expect(withValues("A_KEY=1\nX=1\nA_KEY=2\nB_KEY=3\n", keys)).toBe("A_KEY=new\nX=1\nB_KEY=other\n");
  });

  test("keeps the line endings of Windows and a commented line", () => {
    expect(withValues("# A_KEY=no\r\nA_KEY=1\r\nB_KEY=2\r\n", keys)).toBe("# A_KEY=no\r\nA_KEY=new\r\nB_KEY=other\r\n");
  });
});
