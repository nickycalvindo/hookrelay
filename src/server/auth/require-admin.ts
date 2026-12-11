import { cookies } from "next/headers";
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/server/auth/session";
import { getAuthEnv } from "@/server/env";

export async function requireAdminSession(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const { SESSION_SECRET } = getAuthEnv();
  const result = verifySessionToken(token, SESSION_SECRET);
  if (!result.valid) {
    throw new Error("Unauthorized");
  }
}
