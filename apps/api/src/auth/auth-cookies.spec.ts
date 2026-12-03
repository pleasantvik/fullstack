import type { Request } from "express";
import { describe, expect, it } from "vitest";
import { REFRESH_COOKIE, refreshCookie } from "./auth-cookies.js";

// Only `cookies` is read, so only `cookies` is built. The cast is the price of
// not constructing a whole Express request for a one-field function.
const withCookies = (cookies: Record<string, unknown>) => ({ cookies }) as unknown as Request;

describe("refreshCookie", () => {
  it("returns the cookie when it is a string", () => {
    expect(refreshCookie(withCookies({ [REFRESH_COOKIE]: "abc.def" }))).toBe("abc.def");
  });

  it("treats a missing cookie as none", () => {
    expect(refreshCookie(withCookies({}))).toBeUndefined();
  });

  // Regression (1.8a): cookie-parser turns `j:{"a":1}` into an object, which
  // reached token hashing and answered 500.
  it("treats a JSON-parsed (object) cookie as none", () => {
    expect(refreshCookie(withCookies({ [REFRESH_COOKIE]: { a: 1 } }))).toBeUndefined();
  });
});
