"use client";

import { useFilter, useSearchBox, useSuggest } from "@/search/client";
import { useState } from "react";

/** On the page with the results it searches while somebody types. On any other it waits for Enter, and goes there. */
export function SearchBox() {
  const box = useSearchBox({ path: "/" });
  const [open, setOpen] = useState(false);
  const { suggestions } = useSuggest({ query: open ? box.value : "" });
  return (
    <form
      className="box"
      role="search"
      action={box.action}
      onSubmit={(event) => {
        event.preventDefault();
        setOpen(false);
        box.submit();
      }}
    >
      <input
        type="search"
        aria-label="Search products"
        name={box.name}
        value={box.value}
        aria-busy={box.pending}
        placeholder="Something warm for a cold night"
        autoComplete="off"
        onChange={(event) => {
          setOpen(true);
          box.setValue(event.target.value);
        }}
        onBlur={() => setOpen(false)}
      />
      {box.hidden.map(({ name, value }) => (
        <input key={name + value} type="hidden" name={name} value={value} />
      ))}
      <button>Search</button>
      {open && suggestions.length > 0 && (
        <ul className="suggest">
          {suggestions.map(({ text }) => (
            <li key={text}>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setOpen(false);
                  box.submit(text);
                }}
              >
                {text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

export function PriceSlider({ min, max }: { min: number; max: number }) {
  const price = useFilter("price", { debounce: 200 });
  const top = price.to ?? Math.ceil(max);
  return (
    <label className="slider" aria-busy={price.pending}>
      Up to {top}
      <input
        type="range"
        min={Math.floor(min)}
        max={Math.ceil(max)}
        value={top}
        onChange={(event) => price.set(price.from, Number(event.target.value))}
      />
    </label>
  );
}
