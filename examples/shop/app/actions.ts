"use server";

import { redirect } from "next/navigation";
import { records, events } from "@/search/server";
import { setSession } from "@/search/session";

export async function signIn(form: FormData): Promise<void> {
  const customer = String(form.get("customer") ?? "").trim();
  if (customer === "") return;
  await setSession(customer);
  // What they did before signing in is theirs from here on.
  await events.join(customer);
  redirect("/");
}

export async function signOut(): Promise<void> {
  await setSession(null);
  redirect("/");
}

/** Where a real shop would take the payment. The purchase is sent from here, and never from the page. */
export async function buy(form: FormData): Promise<void> {
  const product = await records.get(String(form.get("id")));
  if (product === null) return;
  const order = crypto.randomUUID();
  await events.send({
    type: "purchase",
    id: product.id,
    eventId: `${order}-1`,
    price: product.price,
    quantity: 1,
    currency: "USD",
  });
  redirect(`/product/${product.id}?bought=1`);
}
