import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  SearchProvider,
  useEvents,
  useFilter,
  useSearch,
  useSearchBox,
  useSimilar,
  useSuggest,
} from "./search";

function Box() {
  const box = useSearchBox();
  const [open, setOpen] = useState(false);
  const { suggestions } = useSuggest({ query: open ? box.value : "" });
  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        setOpen(false);
        box.submit();
      }}
    >
      <input
        type="search"
        aria-label="Search products"
        value={box.value}
        aria-busy={box.pending}
        onChange={(event) => {
          setOpen(true);
          box.setValue(event.target.value);
        }}
      />
      {open &&
        suggestions.map(({ text }) => (
          <button
            key={text}
            type="button"
            className="suggestion"
            onClick={() => (setOpen(false), box.submit(text))}
          >
            {text}
          </button>
        ))}
    </form>
  );
}

function Price({ min, max }: { min: number; max: number }) {
  const price = useFilter("price", { debounce: 200 });
  const top = price.to ?? Math.ceil(max);
  return (
    <input
      type="range"
      aria-label={`Up to ${top}`}
      min={Math.floor(min)}
      max={Math.ceil(max)}
      value={top}
      onChange={(event) => price.set(price.from, Number(event.target.value))}
    />
  );
}

function Similar({ id }: { id: string }) {
  const { hits } = useSimilar({ id, size: 3 });
  return (
    <ul className="similar">
      {hits.map((hit) => (
        <li key={hit.id}>{hit.document.name}</li>
      ))}
    </ul>
  );
}

function Results() {
  const {
    state,
    hits,
    total,
    filters,
    activeFilters,
    clearFilters,
    sort,
    setSort,
    hasMore,
    loadMore,
    pending,
    error,
  } = useSearch();
  const [like, setLike] = useState<string | null>(null);
  const events = useEvents();
  return (
    <main data-state={state} aria-busy={pending}>
      {filters.brand.options.map((o) => (
        <label key={o.value}>
          <input type="checkbox" checked={o.selected} onChange={o.toggle} />{" "}
          {o.value} ({o.count})
        </label>
      ))}
      <label>
        <input
          type="checkbox"
          checked={filters.inStock.on}
          onChange={filters.inStock.toggle}
        />{" "}
        In stock ({filters.inStock.count})
      </label>
      {filters.price.min !== null && filters.price.max !== null && (
        <Price min={filters.price.min} max={filters.price.max} />
      )}
      <button onClick={() => setSort(sort === "price" ? null : "price")}>
        {sort === "price" ? "Lowest price first" : "Best match first"}
      </button>
      {activeFilters.length > 0 && (
        <button onClick={clearFilters}>Clear all</button>
      )}
      {state === "unavailable" ? (
        <p>Search is not available: {error?.message}</p>
      ) : (
        <p>
          <output>{total}</output> products
        </p>
      )}
      <ol>
        {hits.map((hit) => (
          <li key={hit.id} data-position={hit.position}>
            <a href={`#${hit.id}`} onClick={hit.click}>
              {hit.document.name}
            </a>
            , ${hit.document.price}{" "}
            <button
              onClick={() =>
                events.send({
                  type: "add_to_cart",
                  ...hit.ref,
                  price: hit.document.price,
                })
              }
            >
              Add to cart
            </button>{" "}
            <button onClick={() => setLike(hit.id)}>Similar</button>
            {like === hit.id && <Similar id={hit.id} />}
          </li>
        ))}
      </ol>
      {hasMore && (
        <button onClick={loadMore} disabled={pending}>
          Load more
        </button>
      )}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SearchProvider>
      <Box />
      <Results />
    </SearchProvider>
  </StrictMode>,
);
