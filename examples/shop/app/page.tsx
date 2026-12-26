import Link from "next/link";
import { Suspense } from "react";
import { search } from "@/search/server";
import { signedInAs } from "@/search/session";
import type { TreeOption } from "@intent-search/nextjs";
import { HitLink } from "@intent-search/nextjs/link";
import { signIn, signOut } from "./actions";
import { CartButton } from "./cart-button";
import { PriceSlider, SearchBox } from "./controls";

export default async function Shop({
  searchParams,
}: {
  searchParams: Promise<{ [name: string]: string | string[] | undefined }>;
}) {
  const shop = await search(searchParams, { highlight: ["name"] });
  const { filters } = shop;
  const customer = await signedInAs();
  return (
    <main>
      <header>
        <h1>
          <Link href="/">Example shop</Link>
        </h1>
        <Suspense>
          <SearchBox />
        </Suspense>
        <form action={customer ? signOut : signIn}>
          {customer ? (
            <span>{customer}</span>
          ) : (
            <input
              name="customer"
              aria-label="Customer id"
              placeholder="customer-1"
            />
          )}
          <button>{customer ? "Sign out" : "Sign in"}</button>
        </form>
      </header>
      <aside>
        <h2>Category</h2>
        <Tree options={filters.category.options} />
        <h2>Brand</h2>
        <ul>
          {filters.brand.options.map((o) => (
            <li key={o.value}>
              <Link href={o.href} scroll={false} aria-current={o.selected}>
                {o.value} <small>{o.count}</small>
              </Link>
            </li>
          ))}
        </ul>
        <h2>Size</h2>
        <p className="row">
          {filters.size.options.map((o) => (
            <Link
              key={o.value}
              href={o.href}
              scroll={false}
              aria-current={o.selected}
            >
              {o.value}
            </Link>
          ))}
        </p>
        <h2>Rating</h2>
        <ul>
          {filters.rating.options.map((o) => (
            <li key={o.value}>
              <Link href={o.href} scroll={false} aria-current={o.selected}>
                {o.value} <small>{o.count}</small>
              </Link>
            </li>
          ))}
        </ul>
        <h2>Price</h2>
        {filters.price.min !== null && filters.price.max !== null && (
          <Suspense>
            <PriceSlider min={filters.price.min} max={filters.price.max} />
          </Suspense>
        )}
        <form className="row">
          <input
            type="number"
            name={filters.price.form.from}
            defaultValue={filters.price.from ?? ""}
            aria-label="Lowest price"
            placeholder="from"
          />
          <input
            type="number"
            name={filters.price.form.to}
            defaultValue={filters.price.to ?? ""}
            aria-label="Highest price"
            placeholder="to"
          />
          {filters.price.form.hidden.map(({ name, value }) => (
            <input key={name + value} type="hidden" name={name} value={value} />
          ))}
          <button>Set</button>
        </form>
        <h2>More</h2>
        <ul>
          <li>
            <Link
              href={filters.inStock.href}
              scroll={false}
              aria-current={filters.inStock.on}
            >
              In stock <small>{filters.inStock.count}</small>
            </Link>
          </li>
          <li>
            <Link
              href={filters.deal.href}
              scroll={false}
              aria-current={filters.deal.on}
            >
              Today&apos;s deals <small>{filters.deal.count}</small>
            </Link>
          </li>
          <li>
            <Link
              href={filters.discount.hrefFor(30)}
              scroll={false}
              aria-current={filters.discount.value === 30}
            >
              30% off or more
            </Link>
          </li>
        </ul>
      </aside>
      <section>
        <p className="row">
          {shop.activeFilters.map((a) => (
            <Link
              key={a.filter + a.value}
              href={a.href}
              scroll={false}
              className="chip"
            >
              {a.label} ×
            </Link>
          ))}
          {shop.activeFilters.length > 0 && (
            <Link href={shop.clearHref}>Clear all</Link>
          )}
        </p>
        <p className="row" data-state={shop.state}>
          {shop.state === "ok" && <span>{shop.total} products</span>}
          {shop.state === "closest" && (
            <span>
              Nothing matches exactly. These {shop.total} are the closest.
            </span>
          )}
          {shop.state === "filtered_out" && (
            <span>
              Nothing with these filters.{" "}
              <Link href={shop.clearHref}>
                Show everything for “{shop.query}”
              </Link>
            </span>
          )}
          {shop.state === "empty" && (
            <span>Nothing found for “{shop.query}”.</span>
          )}
          {shop.state === "unavailable" && (
            <span>
              Search is not available at the moment. Try again in a minute.
            </span>
          )}
          <Link href={shop.sortHref(null)} aria-current={shop.sort === null}>
            Best match
          </Link>
          <Link
            href={shop.sortHref("price")}
            aria-current={shop.sort === "price"}
          >
            Lowest price
          </Link>
          <Link
            href={shop.sortHref("-created")}
            aria-current={shop.sort === "-created"}
          >
            Newest
          </Link>
        </p>
        <div className="grid">
          {shop.hits.map((hit) => (
            <article key={hit.id}>
              <HitLink hit={hit} href={`/product/${hit.id}`}>
                <h3>
                  {(
                    hit.highlight.name?.[0] ?? [
                      { text: hit.document.name, match: false },
                    ]
                  ).map((piece, i) =>
                    piece.match ? (
                      <mark key={i}>{piece.text}</mark>
                    ) : (
                      piece.text
                    ),
                  )}
                </h3>
              </HitLink>
              <p>{hit.document.description}</p>
              <p>
                <b>${hit.document.price}</b>{" "}
                <Link href={`/brand/${encodeURIComponent(hit.document.brand)}`}>
                  {hit.document.brand}
                </Link>
                {!hit.document.in_stock && " · sold out"}
              </p>
              <small>
                {hit.document.rating === null
                  ? "no rating"
                  : `★ ${hit.document.rating}`}{" "}
                · {hit.document.supplier}
              </small>
              <CartButton hit={hit.ref} price={hit.document.price} />
            </article>
          ))}
        </div>
        <nav className="row" aria-label="Pages">
          {shop.prevHref && <Link href={shop.prevHref}>Previous</Link>}
          {shop.pages.map((p) => (
            <Link key={p.page} href={p.href} aria-current={p.current}>
              {p.page}
            </Link>
          ))}
          {shop.nextHref && <Link href={shop.nextHref}>Next</Link>}
          {shop.moreHref && (
            <Link href={shop.moreHref} scroll={false}>
              Load more
            </Link>
          )}
        </nav>
      </section>
    </main>
  );
}

function Tree({ options }: { options: readonly TreeOption<"links">[] }) {
  return (
    <ul>
      {options.map((o) => (
        <li key={o.path}>
          <Link href={o.href} scroll={false} aria-current={o.selected}>
            {o.value} <small>{o.count}</small>
          </Link>
          {o.children.length > 0 && <Tree options={o.children} />}
        </li>
      ))}
    </ul>
  );
}
