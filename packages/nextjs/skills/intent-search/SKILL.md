---
name: intent-search
description: Add, change or debug search in an app that uses intent-search (the packages @intent-search/nextjs, @intent-search/react and @intent-search/core). Use for a search page, a search box, filters with counts, suggestions, similar records, sending records to a dataset, or reporting clicks and orders.
---

# intent-search

The manual for the installed version is in `node_modules/@intent-search/nextjs/docs/` (`@intent-search/react/docs/` in an app without Next.js). **Read the page for your task before you write code.** This package is newer than what you were trained on, so its names are not the ones you would guess.

| Task | Read |
|---|---|
| Add search to a Next.js app, from nothing | `nextjs.md`, all of it |
| Fields, sending records, keeping them up to date | `data.md` |
| The results page, states, order, pages, suggestions, similar records | `search.md` |
| Filters, counts, a tree of categories, a slider | `filters.md` |
| Clicks, carts, orders, sign-in, the cookie and consent | `events.md` |
| A React app with no server | `react.md` |
| Commands, environment variables, errors, any other endpoint | `reference.md` |

## Order of work in a new app

1. Look at how the app reads its records and at what one of them holds. Look at its existing pages, and follow their folders, styles and import paths.
2. `npx intent-search init`, then replace the example in `search/schema.ts` and `search/source.ts` with the app's own records.
3. `npx tsc --noEmit`. What does not fit the schema is an error here.
4. With the keys in `.env.local`: `npx intent-search push --dry-run`, then `push --yes` and `sync`.
5. The page, then the search box, then filters. Then `HitLink` and the events route.
6. `npx intent-search check`, a build, and open the page with `?q=` and a word from a record.

If the keys are not in `.env.local`, run `npx intent-search datasets`.

- It says the machine is not logged in: run `npx intent-search login` in the background and read what it prints. It opens the console in the person's browser and waits, for 10 minutes at most. Give the person the link and the code, and ask them to log in there. Write the rest of the code meanwhile.
- It lists datasets: ask the person which one this app is for, then `npx intent-search link <name>`. For a new one, `npx intent-search datasets create <name>` first.

`link` writes both keys itself. Do not ask for the keys in the chat, and do not print `.env.local`.

## Rules

- The service key stays on the server: `INTENT_SEARCH_SERVICE_KEY`, never a name that starts with `NEXT_PUBLIC_`. Import `search/server.ts` from server components, route handlers and server actions only.
- Ask before changing a dataset that has records: before `push` when `--dry-run` shows a change, and always before `sync --delete` or `--force`.
- Never run `datasets delete` unless the person asked for that dataset to be deleted, by its name. Nothing brings it back. Say how many records it holds, and wait for their yes before you add `--confirm`.
- Every column a source returns can be read by visitors. Leave out costs, notes, emails and anything else that is not on the page already.
- Call `search()` in a component inside `<Suspense>`, as step 5 of `nextjs.md` does. A new Next.js app has `cacheComponents: true` and does not build otherwise.
- Draw all five states: `ok`, `closest`, `filtered_out`, `empty`, `unavailable`. Do not wrap `search()` in `try` to hide an error, and do not fall back to made-up results.
- Filters are links from the server. Use `useFilter` only for what cannot be a link, such as a slider.
- `customId` comes from the app's session. Never from the page, and never an email address.
- The events route sets a cookie for guests. Tell the person, and point them to "Cookies and consent" in `events.md`.

## When something does not work

| What you see | What it is |
|---|---|
| `invalid_key` | The key in `.env.local` is wrong, or was replaced |
| `origin_not_allowed`, or no suggestions | The page's address is not in `origins`. Add it to the schema, then `push` |
| `invalid_request` that names a field, or a filter with no counts | The dataset is not what the schema says. Run `push` |
| `next build` stops with "uncached or runtime data" | `search()`, or `await params`, is outside `<Suspense>`. Move it into a component of its own |
| No results at all | `npx intent-search check` says whether records were sent |
| Search by meaning finds nothing yet | It is prepared after the first `sync`. `check` says when it is on |

For anything the manual does not say, https://intent-search.dev/llms.txt has the latest: the docs and the whole API.
