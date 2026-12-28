/**
 * The manual, which is written once, in `docs/`.
 *
 *   node scripts/docs.ts copy <package>  into a package, for whoever installs it
 *   node scripts/docs.ts check           every block of code in it, against the SDK's types
 *   node scripts/docs.ts check <folder>  the same for pages kept somewhere else, about the same app
 *
 * A block with a `title` is a whole file of an app. One without is a part, and
 * the comment above it says what is around it, with `$$` where the part goes. A
 * block with both is a part of the file its `title` names. The comments are
 * taken out of what is copied.
 *
 * Code is laid out to be read on a page: no line is wider than the box it is
 * drawn in, and a call that is given more than three things has a line for each.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DOCS = path.join(ROOT, "docs");

interface Page {
  name: string;
  text: string;
  /** Where the app its code belongs to is written to be checked. */
  app: string;
}

const pagesIn = (dir: string, under = ""): Page[] =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".md"))
    .sort()
    .map((name) => ({ name, text: readFileSync(path.join(dir, name), "utf8"), app: path.join(under, name.replace(/\.md$/, "")) }));
const manual = pagesIn(DOCS);

const COMMENT = /<!--[\s\S]*?-->\n?/g;

function copy(name: string): void {
  const to = path.join(ROOT, "packages", name, "docs");
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  for (const page of manual) writeFileSync(path.join(to, page.name), page.text.replace(COMMENT, ""));
}

interface Block {
  /** Where the code is written to be checked. */
  file: string;
  /** A file of the app, and not a part of one. */
  whole: boolean;
  code: string;
  line: number;
  /** What is wrong with how it is laid out. */
  wrong: string | undefined;
}

/** Characters on a line. The narrowest box a page draws code in, a step's, holds 83. */
const WIDTH = 78;

/** What is wrong with how a block is laid out, if anything. */
function layout(code: string, file: string): string | undefined {
  const wide = code.split("\n").find((line) => line.length > WIDTH);
  if (wide !== undefined) return `a line of ${wide.length} characters, and ${WIDTH} fit: ${wide.trim()}`;
  let crowded: string | undefined;
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node) && node.properties.length > 3 && !node.getText().includes("\n")) crowded ??= node.getText();
    ts.forEachChild(node, visit);
  };
  visit(source);
  return crowded === undefined ? undefined : `more than three things on one line: ${crowded}`;
}

/** The imports a part begins with go above what is around it, with the comments among them. */
function around(code: string, frame: string): string {
  if (!frame.includes("$$")) return `${frame}\n${code}`;
  const lines = code.split("\n");
  const from = lines[0]!.startsWith("import ") ? lines.findIndex((line) => line !== "" && !/^(import |\/\/)/.test(line)) : 0;
  return `${lines.slice(0, from).join("\n")}\n${frame.replace("$$", () => lines.slice(from).join("\n"))}`;
}

/**
 * A whole file is copied as it stands, so what it needs has to be in it. An
 * import kept in the comment made `check` pass and the reader's own file fail:
 * `src/signed-in.tsx` was one until 2026-12-29. A `declare` may stay there, for
 * what is the reader's own, such as their database.
 */
function hidden(frame: string | undefined): string | undefined {
  const line = frame?.split("\n").find((one) => one.trimStart().startsWith("import "));
  return line === undefined ? undefined : `a whole file whose import only its comment has: ${line.trim()}`;
}

function blocksOf({ text }: Page): Block[] {
  const found = text.matchAll(/(?:<!-- check\n([\s\S]*?)-->\n)?```(\w+)(?: title="([^"]+)")?\n([\s\S]*?)```/g);
  return [...found]
    .filter(([, , language]) => language === "ts" || language === "tsx")
    .map((match) => {
      const [, frame, language, title, code] = match as unknown as [string, string | undefined, string, string | undefined, string];
      const line = text.slice(0, match.index).split("\n").length;
      const whole = title !== undefined && !frame?.includes("$$");
      const file = whole ? title : path.join(title === undefined ? "parts" : path.dirname(title), `line-${line}.${language}`);
      return { file, whole, code: frame === undefined ? code : around(code, frame), line, wrong: (whole ? hidden(frame) : undefined) ?? layout(code, file) };
    });
}

/** Where the types of Next.js, React and the packages are found from. */
const OUT = path.join(ROOT, "examples/shop/.docs");

function check(folders: readonly string[]): void {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const pages = [...manual, ...folders.flatMap((folder, i) => pagesIn(path.resolve(folder), `from-${i + 1}`))];
  const all = ["env.d.ts"];
  for (const page of pages) {
    const app = path.join(OUT, page.app);
    // Every page but these is about the app the quick start makes, with the fields of the page about the schema.
    const alone = page.app === "react" || page.app === "nextjs";
    const under = alone ? [] : ["nextjs", "data"].map((one) => manual.find(({ app }) => app === one)!);
    const files = new Map<string, string>();
    for (const one of new Set([...under, page])) {
      for (const { file, whole, code } of blocksOf(one)) if (one === page || whole) files.set(file, code);
    }
    for (const [file, code] of files) {
      mkdirSync(path.dirname(path.join(app, file)), { recursive: true });
      writeFileSync(path.join(app, file), code);
      all.push(path.relative(OUT, path.join(app, file)));
    }
  }
  writeFileSync(path.join(OUT, "env.d.ts"), "interface ImportMeta { readonly env: any }\ndeclare function agreed(): boolean;\n");
  writeFileSync(
    path.join(OUT, "tsconfig.json"),
    JSON.stringify({ extends: "../../../tsconfig.base.json", compilerOptions: { noEmit: true, declaration: false, module: "ESNext", moduleResolution: "Bundler", moduleDetection: "force", types: ["node", "react"], paths: Object.fromEntries(["core", "react"].map((name) => [`@intent-search/${name}`, [`../../../packages/${name}/dist/index.d.ts`]])) }, files: all }, null, 2),
  );
  try {
    execFileSync("npx", ["tsc", "-p", OUT], { cwd: ROOT, stdio: "pipe" });
  } catch (error) {
    console.error(String((error as { stdout: Buffer }).stdout));
    process.exit(1);
  }
  // `./filters.md` is a page of the manual, wherever it is written.
  const links = pages.flatMap((page) => [...page.text.matchAll(/\]\(\.\/([\w-]+\.md)(?:#([\w-]+))?\)/g)].map(([, to, at]) => ({ page, to: to!, at })));
  for (const { page, to, at } of links) {
    const found = manual.find(({ name }) => name === to);
    const known = found !== undefined && (at === undefined || [...found.text.matchAll(/^##+ (.+)$/gm)].some(([, title]) => slug(title!) === at));
    if (!known) throw new Error(`${page.name} links to ${to}${at === undefined ? "" : `#${at}`}, which is not there`);
  }
  const wrong = pages.flatMap((page) => blocksOf(page).flatMap((one) => (one.wrong === undefined ? [] : [`${page.name}, the code at line ${one.line}: ${one.wrong}`])));
  if (wrong.length > 0) throw new Error(`code that is hard to read:\n${wrong.join("\n")}`);
  console.log(`${pages.length} pages, ${pages.flatMap(blocksOf).length} blocks of code: all good`);
}

const slug = (title: string) => title.toLowerCase().replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-");

const [, , command, ...given] = process.argv;
if (command === "copy" && given[0] !== undefined) copy(given[0]);
else if (command === "check") check(given);
else throw new Error("copy or check");
