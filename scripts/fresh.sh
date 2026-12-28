#!/usr/bin/env bash
# The packages as a customer gets them: packed, installed into a new Next.js
# app with each package manager, and taken from `init` to a page that builds.
#
#   scripts/fresh.sh <folder> <env file with the keys of a throwaway dataset> [npm|pnpm|bun ...]
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
out=$1 env=$2
shift 2
mkdir -p "$out"
(cd "$here" && bun run build >/dev/null)
rm -f "$out"/*.tgz
for name in core react nextjs; do (cd "$here/packages/$name" && bun pm pack --destination "$out" >/dev/null); done
version=$(node -p "require('$here/packages/core/package.json').version")
tgz() { echo "file:$out/intent-search-$1-$version.tgz"; }

for manager in "${@:-npm}"; do
  echo "== $manager"
  app=$out/$manager
  rm -rf "$app"
  mkdir -p "$app/app"
  cp "$env" "$app/.env.local"
  # Until they are published, the packages find each other by this.
  over="{ \"@intent-search/core\": \"$(tgz core)\", \"@intent-search/react\": \"$(tgz react)\" }"
  [ "$manager" = npm ] && over="{ \"@intent-search/nextjs\": $over }"
  cat >"$app/package.json" <<JSON
{
  "name": "fresh-$manager", "private": true,
  "dependencies": { "next": "${NEXT:-latest}", "react": "${REACT:-latest}", "react-dom": "${REACT:-latest}", "@intent-search/nextjs": "$(tgz nextjs)" },
  "devDependencies": { "typescript": "^5", "@types/node": "^22", "@types/react": "${REACT_TYPES:-latest}" },
  "overrides": $over
}
JSON
  [ "$manager" = pnpm ] && printf 'overrides:\n  "@intent-search/core": "%s"\n  "@intent-search/react": "%s"\n' "$(tgz core)" "$(tgz react)" >"$app/pnpm-workspace.yaml"
  cat >"$app/app/layout.tsx" <<'TSX'
import type { ReactNode } from "react";
export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
TSX
  cat >"$app/app/page.tsx" <<'TSX'
import { Suspense } from "react";
import { HitLink } from "@intent-search/nextjs/link";
import { search } from "../search/server";
import { Box } from "./box";
type Props = { searchParams: Promise<{ [name: string]: string | string[] | undefined }> };
export default function Page(props: Props) {
  return <><Suspense><Box /></Suspense><Suspense><Results {...props} /></Suspense></>;
}
async function Results({ searchParams }: Props) {
  const { hits, total, filters } = await search(searchParams);
  return (
    <>
      <p>{total} products</p>
      {filters.brand.options.map((o) => <a key={o.value} href={o.href}>{o.value} ({o.count})</a>)}
      {hits.map((hit) => <h2 key={hit.id}><HitLink hit={hit} href={"/" + hit.id}>{hit.document.name}</HitLink>, {hit.document.price}</h2>)}
    </>
  );
}
TSX
  # The manual's own pages, as somebody copies them. On 2026-12-28 its results page
  # did not build in what create-next-app makes, and the app here had not the setting.
  node - "$here/docs" "$app" <<'JS'
const { mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { dirname, join } = require("node:path");
const [docs, app] = process.argv.slice(2);
const take = (file, title, change = (code) => code) => {
  const found = readFileSync(join(docs, file), "utf8").split(`title="${title}"\n`)[1]?.split("\n```")[0];
  if (!found) throw new Error(`${file} has no ${title}`);
  mkdirSync(dirname(join(app, title)), { recursive: true });
  writeFileSync(join(app, title), change(found) + "\n");
};
take("nextjs.md", "app/search/search-box.tsx");
take("nextjs.md", "app/search/page.tsx", (code) =>
  'import { SearchBox } from "./search-box";\n' + code.replace("<main>", "<main><Suspense><SearchBox /></Suspense>"));
// The starter's schema has no sizes and no date.
take("filters.md", "app/brand/[name]/page.tsx", (code) => code.replace('size: f.anyOf("sizes")', 'size: f.anyOf("brand")'));
JS
  cat >"$app/app/box.tsx" <<'TSX'
"use client";
import { useSearchBox, useSuggest } from "../search/client";
export function Box() {
  const { value, setValue, pending } = useSearchBox();
  const { suggestions } = useSuggest({ query: value });
  return <><input value={value} aria-busy={pending} onChange={(e) => setValue(e.target.value)} />{suggestions.map((s) => <i key={s.text}>{s.text}</i>)}</>;
}
TSX
  cd "$app"
  case $manager in
    npm) npm install --no-audit --no-fund --loglevel=error; run="npx" ;;
    pnpm) npx --yes pnpm@latest install --silent; run="npx --yes pnpm@latest exec" ;;
    bun) bun install --silent; run="bunx" ;;
  esac
  $run intent-search init --yes
  grep -o 'node_modules/@intent-search/nextjs/skills[^`]*' AGENTS.md | xargs ls
  $run intent-search push --yes
  $run intent-search sync
  $run intent-search check || true
  # Without the setting, then with it, as create-next-app writes it. The second one is started.
  for on in false true; do
    echo "export default { cacheComponents: $on };" >"$app/next.config.mjs"
    $run next build >"$app/build.log" 2>&1 || { cat "$app/build.log"; exit 1; }
    echo "built, cacheComponents: $on"
  done
  $run tsc --noEmit
  $run next start -p 3192 >"$app/start.log" 2>&1 &
  server=$!
  for _ in $(seq 50); do curl -sf -o /dev/null http://localhost:3192/ && break; sleep 0.2; done
  curl -s "http://localhost:3192/?q=jacket" | node -e 'let h = ""; process.stdin.on("data", (d) => (h += d)).on("end", () => console.log(h.replace(/<script.*?<\/script>|<!--.*?-->/gs, "").replace(/<[^>]*>/g, "|").replace(/\|+/g, "|").slice(0, 300)))'
  echo
  curl -s -o /dev/null -w 'an event: %{http_code}\n' -d '{"visit":"8d0f5b52-6f3e-4f0a-9d5c-0b8a4c1e2f37","events":[{"type":"click","id":"1"}]}' http://localhost:3192/api/intent-search
  kill "$server"
  wait "$server" 2>/dev/null || true
done
