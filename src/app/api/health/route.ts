import { connection } from "next/server";
import { getDb } from "@/server/db";

export async function GET(): Promise<Response> {
  // Opt out of build-time prerendering so the DB is checked on every request.
  await connection();
  try {
    await getDb().$queryRaw`SELECT 1`;
    return Response.json({ status: "ok" });
  } catch {
    return Response.json({ status: "error" }, { status: 503 });
  }
}
