import Link from "next/link";
import { HitLink } from "@intent-search/nextjs/link";
import { search } from "@/search/server";

/** Built once and drawn again at most every five minutes, for everybody alike. */
export const revalidate = 300;

export default async function NewArrivals() {
  const { hits } = await search(
    {},
    { sort: "-created", size: 12, personal: false, group: "new" },
  );
  return (
    <main>
      <header>
        <h1>
          <Link href="/">Example shop</Link> / New arrivals
        </h1>
      </header>
      <section>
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
