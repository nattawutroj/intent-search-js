/** The command by itself: the files of `@intent-search/nextjs` that it is made of, and no other. */
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dist = path.join(import.meta.dir, "../dist");
const version = (name: string) => (JSON.parse(readFileSync(path.join(import.meta.dir, "../..", name, "package.json"), "utf8")) as { version: string }).version;

test("every file one of them asks for is there", () => {
  const files = readdirSync(dist);
  expect(files).toContain("cli.js");
  for (const file of files) {
    const text = readFileSync(path.join(dist, file), "utf8");
    // Both ways a file is named: an import, and a path made from this one's.
    for (const [, name] of text.matchAll(/["']\.\/([a-z]+\.js)["']/g)) expect(files).toContain(name!);
  }
});

test("it says to install the package before the files that import it are used", async () => {
  const cwd = mkdtempSync(path.join(tmpdir(), "intent-search-cli-"));
  const run = Bun.spawn(["node", path.join(dist, "cli.js"), "init"], { cwd, stdin: "ignore", stdout: "pipe", env: { PATH: process.env.PATH ?? "" } });
  const out = await new Response(run.stdout).text();
  expect(await run.exited).toBe(0);
  expect(existsSync(path.join(cwd, "search/schema.ts"))).toBe(true);
  expect(out).toContain("1. npm install @intent-search/nextjs");
  rmSync(cwd, { recursive: true });
});

test("the four packages are one version", () => {
  expect(new Set(["core", "react", "nextjs", "cli"].map(version)).size).toBe(1);
});
