"use client";

import { useActionState } from "react";
import { createSourceAction, type FormActionState } from "./actions";

const initialState: FormActionState = { error: null };

export function CreateSourceForm() {
  const [state, formAction, isPending] = useActionState(
    createSourceAction,
    initialState,
  );

  return (
    <form
      action={formAction}
      className="border-b border-zinc-200 bg-white px-6 py-4 dark:border-zinc-800 dark:bg-zinc-900"
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-44 flex-1">
          <label
            htmlFor="source-name"
            className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400"
          >
            Name
          </label>
          <input
            id="source-name"
            name="name"
            type="text"
            required
            placeholder="Stripe Billing"
            className="w-full rounded border border-zinc-200 bg-white px-2.5 py-1.5 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
        </div>

        <div className="min-w-40 flex-1">
          <label
            htmlFor="source-slug"
            className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400"
          >
            Slug
          </label>
          <input
            id="source-slug"
            name="slug"
            type="text"
            required
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            placeholder="stripe-billing"
            className="w-full rounded border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-sm text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
        </div>

        <div className="w-48">
          <label
            htmlFor="source-scheme"
            className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400"
          >
            Verification scheme
          </label>
          <select
            id="source-scheme"
            name="scheme"
            defaultValue="STANDARD_WEBHOOKS"
            className="w-full rounded border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          >
            <option value="STANDARD_WEBHOOKS">STANDARD_WEBHOOKS</option>
            <option value="GITHUB">GITHUB</option>
            <option value="NONE">NONE</option>
          </select>
        </div>

        <button
          type="submit"
          disabled={isPending}
          className="rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {isPending ? "Creating..." : "Create source"}
        </button>
      </div>

      {state.error ? (
        <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-400">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
