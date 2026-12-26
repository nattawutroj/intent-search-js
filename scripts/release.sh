#!/usr/bin/env bash
# Publish the three packages at the version their package.json says. npm asks
# who you are for each, so run it in a terminal of your own.
#
#   scripts/release.sh             ask npm, and publish
#   scripts/release.sh --dry-run   everything but the publishing
#
# One that is already there is passed over, so a run that stopped half way can
# be started again. npm checks a package before it shows it: a new one took up
# to four minutes, and is a 0.0.0-stage with nothing in it until then.
set -euo pipefail
cd "$(dirname "$0")/.."

[ -z "$(git status --porcelain)" ] || { echo "commit your changes first"; exit 1; }
version=$(node -p "require('./packages/core/package.json').version")

bun install --frozen-lockfile >/dev/null
bun run build >/dev/null
bun run typecheck >/dev/null
bun run test

out=$(mktemp -d)
for name in core react nextjs; do
  (cd "packages/$name" && bun pm pack --destination "$out" >/dev/null)
  # bun takes the version of "workspace:*" from bun.lock, which does not follow
  # package.json by itself. A package that asks for a core nobody published
  # cannot be installed, and its version is used up.
  tar -xzOf "$out/intent-search-$name-$version.tgz" package/package.json | node -e '
    const made = JSON.parse(require("fs").readFileSync(0, "utf8"));
    const wrong = Object.entries(made.dependencies ?? {}).filter(([name, at]) => name.startsWith("@intent-search/") && at !== made.version);
    if (wrong.length > 0) { console.error(made.name, "asks for", wrong.join(" "), "and is", made.version, "- correct the versions in bun.lock"); process.exit(1); }'
done

for name in core react nextjs; do
  if [ -n "$(npm view "@intent-search/$name@$version" version 2>/dev/null)" ]; then
    echo "@intent-search/$name@$version is there already"
  else
    npm publish "$out/intent-search-$name-$version.tgz" --access public "$@"
  fi
done
