/** `npx intent-search login`, run as somebody runs it, against an API that is played here. */
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { withValues } from "../src/login.js";

const SERVICE = "nsk_service_key_of_the_test";
const CLIENT = "nsk_client_key_of_the_test";
const cli = path.join(import.meta.dir, "../dist/cli.js");

/** What the API says each time it is asked, the last one for ever. */
let answers: unknown[] = [];
let asked: { path: string; body: { project?: string; device_code?: string } }[] = [];

const api = Bun.serve({
  port: 0,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    asked.push({ path: pathname, body: (await request.json()) as { project?: string } });
    if (pathname === "/cli/login") {
      return Response.json(
        { device_code: "the terminal's own", user_code: "WDJB-MJHT", verify_url: "https://console.example.test/connect?code=WDJB-MJHT", expires_in: 3, interval: 0.02 },
        { status: 201 },
      );
    }
    const answer = answers.length > 1 ? answers.shift() : answers[0];
    return answer instanceof Response ? answer.clone() : Response.json(answer);
  },
});

const approved = { status: "approved", dataset: { id: "shop", name: "My shop" }, service_key: SERVICE, client_key: CLIENT };
const folders: string[] = [];
let cwd: string;

beforeEach(() => {
  cwd = mkdtempSync(path.join(tmpdir(), "intent-search-login-"));
  folders.push(cwd);
  asked = [];
  answers = [approved];
});

afterAll(async () => {
  await api.stop(true);
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

async function run(args: string[] = [], env: { [name: string]: string } = {}) {
  const { INTENT_SEARCH_SERVICE_KEY: _one, NEXT_PUBLIC_INTENT_SEARCH_CLIENT_KEY: _two, ...rest } = process.env;
  const child = Bun.spawn(["node", cli, "login", ...args], {
    cwd,
    env: { ...rest, CI: "1", INTENT_SEARCH_URL: api.url.origin, ...env },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  return { code: await child.exited, out, err };
}

const envFile = () => readFileSync(path.join(cwd, ".env.local"), "utf8");

describe("login", () => {
  test("shows the code and the page, waits, and writes both keys without printing them", async () => {
    writeFileSync(path.join(cwd, "package.json"), JSON.stringify({ name: "@acme/shop" }));
    answers = [{ status: "pending" }, new Response("starting again", { status: 502 }), { status: "pending" }, approved];
    const { code, out, err } = await run();
    expect(err).toBe("");
    expect(code).toBe(0);
    expect(out).toContain("WDJB-MJHT");
    expect(out).toContain("https://console.example.test/connect?code=WDJB-MJHT");
    expect(out).toContain('Connected to "My shop"');
    expect(out).toContain("Next: npx intent-search init");
    expect(out).not.toContain(SERVICE);
    expect(out).not.toContain(CLIENT);
    expect(envFile()).toBe(`INTENT_SEARCH_SERVICE_KEY=${SERVICE}\nNEXT_PUBLIC_INTENT_SEARCH_CLIENT_KEY=${CLIENT}\n`);
    expect(statSync(path.join(cwd, ".env.local")).mode & 0o777).toBe(0o600);
    expect(asked[0]).toEqual({ path: "/cli/login", body: { project: "shop" } });
    expect(asked.slice(1).every((one) => one.path === "/cli/login/wait" && one.body.device_code === "the terminal's own")).toBe(true);
    expect(asked).toHaveLength(5);
  });

  test("writes nothing when the answer is no, and when nobody answers", async () => {
    answers = [{ status: "denied" }];
    const no = await run();
    expect(no.code).toBe(1);
    expect(no.err).toContain("Cancelled in the console");

    answers = [{ status: "expired" }];
    const late = await run();
    expect(late.code).toBe(1);
    expect(late.err).toContain("npx intent-search login");
    expect(existsSync(path.join(cwd, ".env.local"))).toBe(false);
  });

  test("does not take the place of a key that is there without being told to", async () => {
    const before = "DATABASE_URL=postgres://here\nINTENT_SEARCH_SERVICE_KEY=nsk_old\n";
    writeFileSync(path.join(cwd, ".env.local"), before);
    const asks = await run();
    expect(asks.code).toBe(1);
    expect(asks.err).toContain("--yes");
    expect(asked).toHaveLength(0);
    expect(envFile()).toBe(before);

    expect((await run(["--yes"])).code).toBe(0);
    expect(envFile()).toBe(`DATABASE_URL=postgres://here\nINTENT_SEARCH_SERVICE_KEY=${SERVICE}\nNEXT_PUBLIC_INTENT_SEARCH_CLIENT_KEY=${CLIENT}\n`);
  });

  test("says when git would commit the keys, and when the shell hides them", async () => {
    Bun.spawnSync(["git", "init", "-q"], { cwd });
    const open = await run(["--yes"], { INTENT_SEARCH_SERVICE_KEY: "nsk_of_the_shell" });
    expect(open.out).toContain("git does not ignore .env.local");
    expect(open.out).toContain("INTENT_SEARCH_SERVICE_KEY is also set in your shell");
    writeFileSync(path.join(cwd, ".gitignore"), ".env*\n");
    const closed = await run(["--yes"]);
    expect(closed.out).not.toContain("git does not ignore");
    expect(closed.out).not.toContain("your shell");
  });

  test("says which address did not answer", async () => {
    const { code, err } = await run([], { INTENT_SEARCH_URL: "http://127.0.0.1:9" });
    expect(code).toBe(1);
    expect(err).toContain("http://127.0.0.1:9/cli/login could not be reached");
  });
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
