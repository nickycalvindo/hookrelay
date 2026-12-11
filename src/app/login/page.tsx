import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Sign in - hookrelay",
};

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-50 px-4 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <div className="w-full max-w-sm rounded border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mb-5 border-b border-zinc-200 pb-3 dark:border-zinc-800">
          <h1 className="font-mono text-base font-semibold">hookrelay</h1>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Admin sign in
          </p>
        </div>
        <Suspense
          fallback={
            <div className="text-xs text-zinc-500 dark:text-zinc-400">
              Loading...
            </div>
          }
        >
          <LoginForm />
        </Suspense>
      </div>
    </main>
  );
}
