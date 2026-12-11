"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  createSessionToken,
  getClearSessionCookieOptions,
  getSessionCookieOptions,
  sanitizeRedirectPath,
  SESSION_COOKIE_NAME,
  verifyPassword,
} from "@/server/auth/session";
import { getAuthEnv } from "@/server/env";

export interface LoginActionState {
  error: string | null;
}

const loginFormSchema = z.object({
  password: z.string().min(1, "Password is required."),
  next: z.string().optional(),
});

export async function loginAction(
  _prevState: LoginActionState,
  formData: FormData,
): Promise<LoginActionState> {
  const parsed = loginFormSchema.safeParse({
    password: formData.get("password"),
    next: formData.get("next") ?? undefined,
  });

  if (!parsed.success) {
    return { error: "Password is required." };
  }

  const env = getAuthEnv();
  const valid = verifyPassword(parsed.data.password, env.ADMIN_PASSWORD_HASH);
  if (!valid) {
    return { error: "Invalid password." };
  }

  const token = createSessionToken(env.SESSION_SECRET);
  const cookieStore = await cookies();
  cookieStore.set(
    SESSION_COOKIE_NAME,
    token,
    getSessionCookieOptions(env.NODE_ENV === "production"),
  );

  redirect(sanitizeRedirectPath(parsed.data.next));
}

export async function logoutAction(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(
    SESSION_COOKIE_NAME,
    "",
    getClearSessionCookieOptions(process.env["NODE_ENV"] === "production"),
  );
  redirect("/login");
}
