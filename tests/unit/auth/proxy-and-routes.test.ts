import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as loginPost } from "@/app/api/auth/login/route";
import { POST as logoutPost } from "@/app/api/auth/logout/route";
import { proxy } from "@/proxy";
import {
  createSessionToken,
  hashPassword,
  SESSION_COOKIE_NAME,
} from "@/server/auth/session";

const TEST_PASSWORD = "operator-secret-password";
const TEST_SECRET = "x".repeat(48);

describe("auth proxy and auth API routes", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env["ADMIN_PASSWORD_HASH"] = hashPassword(TEST_PASSWORD);
    process.env["SESSION_SECRET"] = TEST_SECRET;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("redirects signed-out page requests to /login while keeping ingest, health, and auth routes reachable", () => {
    const rootRes = proxy(new NextRequest("http://localhost:3000/"));
    expect(rootRes.status).toBe(307);
    expect(rootRes.headers.get("location")).toBe("http://localhost:3000/login");

    const deepRes = proxy(
      new NextRequest("http://localhost:3000/sources?filter=active"),
    );
    expect(deepRes.status).toBe(307);
    expect(deepRes.headers.get("location")).toBe(
      "http://localhost:3000/login?next=%2Fsources%3Ffilter%3Dactive",
    );

    // Protected admin API returns 401
    const adminApiRes = proxy(
      new NextRequest("http://localhost:3000/api/sources"),
    );
    expect(adminApiRes.status).toBe(401);

    // Public routes remain reachable without a cookie
    for (const url of [
      "http://localhost:3000/api/ingest/demo",
      "http://localhost:3000/api/health",
      "http://localhost:3000/api/auth/login",
      "http://localhost:3000/login",
    ]) {
      const res = proxy(new NextRequest(url));
      expect(res.status, `Expected ${url} to pass through`).toBe(200);
      expect(res.headers.get("location")).toBeNull();
    }
  });

  it("allows authenticated requests with a valid cookie and rejects tampered or expired cookies", () => {
    const validToken = createSessionToken(TEST_SECRET);
    const okReq = new NextRequest("http://localhost:3000/", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${validToken}` },
    });
    const okRes = proxy(okReq);
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("location")).toBeNull();

    // Authenticated GET /login redirects to /
    const loginReq = new NextRequest("http://localhost:3000/login", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${validToken}` },
    });
    const loginRes = proxy(loginReq);
    expect(loginRes.status).toBe(307);
    expect(loginRes.headers.get("location")).toBe("http://localhost:3000/");

    // Tampered cookie redirects to /login
    const tamperedReq = new NextRequest("http://localhost:3000/", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${validToken}tampered` },
    });
    const tamperedRes = proxy(tamperedReq);
    expect(tamperedRes.status).toBe(307);
    expect(tamperedRes.headers.get("location")).toBe(
      "http://localhost:3000/login",
    );

    // Expired cookie redirects to /login
    const expiredToken = createSessionToken(TEST_SECRET, {
      now: () => Date.now() - 7200 * 1000,
      ttlSeconds: 60,
    });
    const expiredReq = new NextRequest("http://localhost:3000/", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=${expiredToken}` },
    });
    const expiredRes = proxy(expiredReq);
    expect(expiredRes.status).toBe(307);
    expect(expiredRes.headers.get("location")).toBe(
      "http://localhost:3000/login",
    );
  });

  it("POST /api/auth/login issues signed HttpOnly SameSite=Lax cookie and POST /api/auth/logout clears it", async () => {
    // Wrong password -> 401
    const badRes = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: "wrong-password" }),
      }),
    );
    expect(badRes.status).toBe(401);
    expect(badRes.cookies.get(SESSION_COOKIE_NAME)).toBeUndefined();

    // Valid password -> 200 with signed cookie
    const goodRes = await loginPost(
      new Request("http://localhost:3000/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: TEST_PASSWORD }),
      }),
    );
    expect(goodRes.status).toBe(200);
    const issued = goodRes.cookies.get(SESSION_COOKIE_NAME);
    expect(issued?.value).toBeTruthy();

    const setCookieHeader = goodRes.headers.get("set-cookie") ?? "";
    expect(setCookieHeader).toContain("HttpOnly");
    expect(setCookieHeader.toLowerCase()).toContain("samesite=lax");

    // Issued cookie grants access through proxy
    const authedProxyRes = proxy(
      new NextRequest("http://localhost:3000/", {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${issued!.value}` },
      }),
    );
    expect(authedProxyRes.status).toBe(200);

    // Logout clears cookie
    const outRes = await logoutPost();
    expect(outRes.status).toBe(200);
    const clearedHeader = outRes.headers.get("set-cookie") ?? "";
    expect(clearedHeader).toContain(`${SESSION_COOKIE_NAME}=;`);
    expect(clearedHeader).toContain("Max-Age=0");
  });
});
