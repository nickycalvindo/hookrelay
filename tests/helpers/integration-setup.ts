import "dotenv/config";
import { hashPassword } from "@/server/auth/session";

const testDatabaseUrl = process.env["DATABASE_URL_TEST"];
if (!testDatabaseUrl) {
  throw new Error(
    "DATABASE_URL_TEST must be set in the environment or .env to run integration tests.",
  );
}

// Point application code (getDb / getEnv) at the isolated test database.
process.env["DATABASE_URL"] = testDatabaseUrl;

// Provide isolated auth defaults when running integration tests without auth vars in .env.
if (!process.env["ADMIN_PASSWORD_HASH"]) {
  process.env["ADMIN_PASSWORD_HASH"] = hashPassword("integration-test-password");
}
if (!process.env["SESSION_SECRET"]) {
  process.env["SESSION_SECRET"] =
    "integration-test-session-secret-at-least-32-chars";
}
