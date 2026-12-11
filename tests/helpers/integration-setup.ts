import "dotenv/config";

const testDatabaseUrl = process.env["DATABASE_URL_TEST"];
if (!testDatabaseUrl) {
  throw new Error(
    "DATABASE_URL_TEST must be set in the environment or .env to run integration tests.",
  );
}

// Point application code (getDb / getEnv) at the isolated test database.
process.env["DATABASE_URL"] = testDatabaseUrl;
