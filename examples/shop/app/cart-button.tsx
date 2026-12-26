"use client";

import { sendEvent } from "@intent-search/nextjs/client";
import type { HitRef } from "@intent-search/nextjs";
import { useState } from "react";

export function CartButton({ hit, price }: { hit: HitRef; price: number }) {
  const [added, setAdded] = useState(false);
  return (
    <button
      onClick={() => {
        setAdded(true);
        sendEvent({
          type: "add_to_cart",
          ...hit,
          price,
          quantity: 1,
          currency: "USD",
        });
      }}
    >
      {added ? "In your cart" : "Add to cart"}
    </button>
  );
}
