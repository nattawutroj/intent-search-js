import type { HitRef } from "@intent-search/core";
import { TrackedLink, type NextLinkProps } from "./track.js";

export type HitLinkProps = NextLinkProps & {
  /** The result it opens. Only its `ref` is sent to the browser. */
  hit: { readonly ref: HitRef };
};

/**
 * A `<Link>` to a result, which tells your server when somebody opens it.
 * Everything a `next/link` takes, it takes.
 *
 * ```tsx
 * <HitLink hit={hit} href={`/product/${hit.id}`}>{hit.document.name}</HitLink>
 * ```
 */
export function HitLink({ hit, ...link }: HitLinkProps) {
  return <TrackedLink {...link} hit={hit.ref} />;
}
