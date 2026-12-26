import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { records, similar } from "@/search/server";
import { HitLink } from "@intent-search/nextjs/link";
import { buy } from "@/app/actions";
import { SearchBox } from "@/app/controls";

export default async function Product({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ bought?: string }>;
}) {
  const { id } = await params;
  const { bought } = await searchParams;
  const [product, like] = await Promise.all([
    records.get(id),
    similar({ id, size: 4 }),
  ]);
  if (product === null) notFound();
  return (
    <main>
      <header>
        <h1>
          <Link href="/">Example shop</Link> / {product.name}
        </h1>
        <Suspense>
          <SearchBox />
        </Suspense>
      </header>
      <section>
        <p>{product.description}</p>
        <p>
          <b>${product.price}</b> {product.brand}, {product.color}
        </p>
        {bought ? (
          <p role="status">Thank you for your order.</p>
        ) : (
          <form action={buy}>
            <input type="hidden" name="id" value={product.id} />
            <button>Buy now</button>
          </form>
        )}
        {like.hits.length > 0 && (
          <>
            <h2>Similar products</h2>
            <div className="grid">
              {like.hits.map((hit) => (
                <article key={hit.id}>
                  <HitLink hit={hit} href={`/product/${hit.id}`}>
                    <h3>{hit.document.name}</h3>
                  </HitLink>
                  <b>${hit.document.price}</b>
                </article>
              ))}
            </div>
          </>
        )}
      </section>
    </main>
  );
}
