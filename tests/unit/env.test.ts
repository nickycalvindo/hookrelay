import { describe, expect, it } from "vitest";
import { hashPassword } from "@/server/auth/session";
import { parseEnv } from "@/server/env";

const VALID_BASE_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://hookrelay:hookrelay@localhost:5432/hookrelay",
  ADMIN_PASSWORD_HASH: hashPassword("test-admin-password"),
  SESSION_SECRET: "s".repeat(48),
};

describe("env validation", () => {
  it("U25: missing required variables throw readable errors naming each variable", () => {
    expect(() =>
      parseEnv({
        ...VALID_BASE_ENV,
        DATABASE_URL: undefined,
      }),
    ).toThrow(/Invalid environment variables[\s\S]*DATABASE_URL/);

    expect(() =>
      parseEnv({
        ...VALID_BASE_ENV,
        ADMIN_PASSWORD_HASH: undefined,
      }),
    ).toThrow(/Invalid environment variables[\s\S]*ADMIN_PASSWORD_HASH/);

    expect(() =>
      parseEnv({
        ...VALID_BASE_ENV,
        SESSION_SECRET: undefined,
      }),
    ).toThrow(/Invalid environment variables[\s\S]*SESSION_SECRET/);

    expect(() =>
      parseEnv({
        ...VALID_BASE_ENV,
        SESSION_SECRET: "too-short",
      }),
    ).toThrow(/SESSION_SECRET/);

    expect(() =>
      parseEnv({
        ...VALID_BASE_ENV,
        DATABASE_URL: "https://not-postgres.example.com",
      }),
    ).toThrow(/DATABASE_URL/);
  });

  it("parses valid environment variables with typed defaults", () => {
    const parsed = parseEnv(VALID_BASE_ENV);
    expect(parsed.DATABASE_URL).toBe(VALID_BASE_ENV.DATABASE_URL);
    expect(parsed.ALLOW_PRIVATE_DESTINATIONS).toBe(false);

    const withPrivate = parseEnv({
      ...VALID_BASE_ENV,
      ALLOW_PRIVATE_DESTINATIONS: "true",
    });
    expect(withPrivate.ALLOW_PRIVATE_DESTINATIONS).toBe(true);
  });
});
