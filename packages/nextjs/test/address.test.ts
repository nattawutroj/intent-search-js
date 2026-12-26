import { afterEach, describe, expect, mock, test } from "bun:test";
import { createClient } from "@intent-search/core";
import { products } from "../../core/test/shop.js";

// It throws wherever Next.js has not said that this is a server.
mock.module("server-only", () => ({}));
const { createServerSearch } = await import("@intent-search/nextjs/server");

const NAMES = ["INTENT_SEARCH_URL", "NEXT_PUBLIC_INTENT_SEARCH_URL"] as const;
const before = NAMES.map((name) => process.env[name]);
const PUBLIC = "https://api.intent-search.dev";

/** Where a page's searches go, with these two variables. */
function address(own: string | undefined, shared: string | undefined): string {
  [own, shared].forEach((value, at) => (value === undefined ? delete process.env[NAMES[at]!] : (process.env[NAMES[at]!] = value)));
  return createServerSearch(products, { api: { key: "k" } }).client().url;
}

afterEach(() => {
  address(before[0], before[1]);
});

describe("where the API is", () => {
  test("the server's own address, then the browser's, then the public one", () => {
    expect(address("https://a.example", "https://b.example")).toBe("https://a.example");
    expect(address(undefined, "https://b.example")).toBe("https://b.example");
    expect(address(undefined, undefined)).toBe(PUBLIC);
  });

  test("a variable with nothing after its = is not an address", () => {
    expect(address("", "https://b.example")).toBe("https://b.example");
    expect(address("", "")).toBe(PUBLIC);
    expect(createClient({ key: "k", url: "" }).url).toBe(PUBLIC);
  });
});
