import { NextResponse } from "next/server";
import {
  getClearSessionCookieOptions,
  SESSION_COOKIE_NAME,
} from "@/server/auth/session";

export async function POST(): Promise<NextResponse> {
  const response = NextResponse.json({ ok: true }, { status: 200 });
  response.cookies.set(
    SESSION_COOKIE_NAME,
    "",
    getClearSessionCookieOptions(process.env["NODE_ENV"] === "production"),
  );
  return response;
}
