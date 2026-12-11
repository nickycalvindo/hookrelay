import { z } from "zod";

const postgresUrlSchema = z
  .string()
  .min(1, "Must be a non-empty PostgreSQL connection URL")
  .refine(
    (value) => {
      try {
        const parsed = new URL(value);
        return (
          parsed.protocol === "postgres:" || parsed.protocol === "postgresql:"
        );
      } catch {
        return false;
      }
    },
    { message: "Must be a valid postgres:// or postgresql:// URL" },
  );

const scryptHashSchema = z
  .string()
  .min(1, "ADMIN_PASSWORD_HASH is required")
  .refine(
    (value) => {
      const parts = value.split("$");
      return (
        parts.length === 3 &&
        parts[0] === "scrypt" &&
        (parts[1]?.length ?? 0) >= 16 &&
        (parts[2]?.length ?? 0) >= 32 &&
        /^[0-9a-fA-F]+$/.test(parts[1] ?? "") &&
        /^[0-9a-fA-F]+$/.test(parts[2] ?? "")
      );
    },
    {
      message:
        "ADMIN_PASSWORD_HASH must be formatted as scrypt$<saltHex>$<hashHex>",
    },
  );

const sessionSecretSchema = z
  .string()
  .min(32, "SESSION_SECRET must be at least 32 characters");

const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  DATABASE_URL: postgresUrlSchema,
  DATABASE_URL_TEST: postgresUrlSchema.optional(),
  ADMIN_PASSWORD_HASH: scryptHashSchema,
  SESSION_SECRET: sessionSecretSchema,
  ALLOW_PRIVATE_DESTINATIONS: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
});

const dbEnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  DATABASE_URL: postgresUrlSchema,
});

const authEnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  ADMIN_PASSWORD_HASH: scryptHashSchema,
  SESSION_SECRET: sessionSecretSchema,
});

export type Env = z.infer<typeof envSchema>;
export type DbEnv = z.infer<typeof dbEnvSchema>;
export type AuthEnv = z.infer<typeof authEnvSchema>;

function formatZodError(error: z.ZodError): Error {
  const details = error.issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join(".") : "env";
      return `  - ${path}: ${issue.message}`;
    })
    .join("\n");
  return new Error(`Invalid environment variables:\n${details}`);
}

export function parseEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw formatZodError(result.error);
  }
  return result.data;
}

export function parseDbEnv(source: NodeJS.ProcessEnv = process.env): DbEnv {
  const result = dbEnvSchema.safeParse(source);
  if (!result.success) {
    throw formatZodError(result.error);
  }
  return result.data;
}

export function parseAuthEnv(source: NodeJS.ProcessEnv = process.env): AuthEnv {
  const result = authEnvSchema.safeParse(source);
  if (!result.success) {
    throw formatZodError(result.error);
  }
  return result.data;
}

let cachedEnv: Env | undefined;

export function getEnv(): Env {
  if (!cachedEnv) {
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}

export function getDbEnv(): DbEnv {
  return parseDbEnv(process.env);
}

export function getAuthEnv(): AuthEnv {
  return parseAuthEnv(process.env);
}

export function resetEnvCache(): void {
  cachedEnv = undefined;
}
