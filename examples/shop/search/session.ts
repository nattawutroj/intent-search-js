import "server-only";
import { cookies } from "next/headers";

/** Stands in for a real session, such as Auth.js. A real one is signed; this one is only for the example. */
const SESSION = "example_session";

export async function signedInAs(): Promise<string | undefined> {
  return (await cookies()).get(SESSION)?.value;
}

export async function setSession(customer: string | null): Promise<void> {
  const jar = await cookies();
  if (customer === null) jar.delete(SESSION);
  else
    jar.set(SESSION, customer, { httpOnly: true, sameSite: "lax", path: "/" });
}
