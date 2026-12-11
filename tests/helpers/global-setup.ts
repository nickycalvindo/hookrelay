import "dotenv/config";
import { execSync } from "node:child_process";

export default function globalSetup(): void {
  const testDatabaseUrl = process.env["DATABASE_URL_TEST"];
  if (!testDatabaseUrl) {
    throw new Error(
      "DATABASE_URL_TEST must be set in the environment or .env to run integration tests.",
    );
  }

  if (
    process.env["DATABASE_URL"] &&
    process.env["DATABASE_URL"] === testDatabaseUrl
  ) {
    throw new Error(
      "Refusing to run integration tests: DATABASE_URL_TEST must point to a different database than DATABASE_URL.",
    );
  }

  execSync("npx prisma migrate deploy", {
    stdio: "inherit",
    env: {
      ...process.env,
      DATABASE_URL: testDatabaseUrl,
    },
  });
}
