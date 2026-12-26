import Link from "next/link";
import { brandFilters } from "@/search/filters";
import { search } from "@/search/server";
import { HitLink } from "@intent-search/nextjs/link";

interface Props {
  params: Promise<{ name: string }>;
  searchParams: Promise<{ [name: string]: string | string[] | undefined }>;
}

/** One brand's page: locked to its records, with filters of its own. */
export default async function Brand({ params, searchParams }: Props) {
  const brand = decodeURIComponent((await params).name);
  const { hits, total, filters } = await search(searchParams, {
    where: { brand },
    filters: brandFilters,
  });
  return (
    <main>
      <header>
        <h1>
          <Link href="/">Example shop</Link> / {brand}
        </h1>
      </header>
      <aside>
        <h2>Colour</h2>
        <ul>
          {filters.color.options.map((o) => (
            <li key={o.value}>
              <Link href={o.href} scroll={false} aria-current={o.selected}>
                {o.value} <small>{o.count}</small>
              </Link>
            </li>
          ))}
        </ul>
      </aside>
      <section>
        <p>{total} products</p>
        <div className="grid">
          {hits.map((hit) => (
            <article key={hit.id}>
              <HitLink hit={hit} href={`/product/${hit.id}`}>
                <h3>{hit.document.name}</h3>
              </HitLink>
              <b>${hit.document.price}</b>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
