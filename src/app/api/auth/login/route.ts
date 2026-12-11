import { NextResponse } from "next/server";
import { z } from "zod";
import {
  createSessionToken,
  getSessionCookieOptions,
  SESSION_COOKIE_NAME,
  verifyPassword,
} from "@/server/auth/session";
import { getAuthEnv } from "@/server/env";

const loginBodySchema = z.object({
  password: z.string().min(1, "Password is required"),
});

export async function POST(request: Request): Promise<NextResponse> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body" },
      { status: 400 },
    );
  }

  const parsed = loginBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Password is required" },
      { status: 400 },
    );
  }

  const env = getAuthEnv();
  const valid = verifyPassword(parsed.data.password, env.ADMIN_PASSWORD_HASH);
  if (!valid) {
    return NextResponse.json({ error: "Invalid password" }, { status: 401 });
  }

  const token = createSessionToken(env.SESSION_SECRET);
  const response = NextResponse.json({ ok: true }, { status: 200 });
  response.cookies.set(
    SESSION_COOKIE_NAME,
    token,
    getSessionCookieOptions(env.NODE_ENV === "production"),
  );
  return response;
}
