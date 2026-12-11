"use client";

import { useActionState, useState } from "react";
import {
  createDestinationAction,
  type FormActionState,
  updateDestinationUrlAction,
} from "../actions";

const initialState: FormActionState = { error: null, success: null };

export function CreateDestinationForm({ sourceId }: { sourceId: string }) {
  const [state, formAction, isPending] = useActionState(
    createDestinationAction,
    initialState,
  );

  return (
    <form
      action={formAction}
      className="border-b border-zinc-200 bg-white px-6 py-4 dark:border-zinc-800 dark:bg-zinc-900"
    >
      <input type="hidden" name="sourceId" value={sourceId} />
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-64 flex-1">
          <label
            htmlFor="destination-url"
            className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400"
          >
            Add destination URL
          </label>
          <input
            id="destination-url"
            name="url"
            type="url"
            required
            placeholder="https://service.example.com/webhooks/hookrelay"
            className="w-full rounded border border-zinc-200 bg-white px-2.5 py-1.5 font-mono text-xs text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
        </div>

        <button
          type="submit"
          disabled={isPending}
          className="rounded bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {isPending ? "Adding..." : "Add destination"}
        </button>
      </div>

      {state.error ? (
        <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-400">
          {state.error}
        </p>
      ) : null}
      {state.success ? (
        <p className="mt-2 text-xs text-green-600 dark:text-green-500">
          {state.success}
        </p>
      ) : null}
    </form>
  );
}

export function EditDestinationUrlForm({
  destinationId,
  currentUrl,
}: {
  destinationId: string;
  currentUrl: string;
}) {
  const [editing, setEditing] = useState(false);
  const [state, formAction, isPending] = useActionState(
    updateDestinationUrlAction,
    initialState,
  );

  if (!editing) {
    return (
      <div className="flex items-center gap-2">
        <code className="break-all font-mono text-xs text-zinc-900 dark:text-zinc-100">
          {currentUrl}
        </code>
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="rounded border border-zinc-200 px-2 py-0.5 text-xs text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          Edit
        </button>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-1.5">
      <input type="hidden" name="destinationId" value={destinationId} />
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          name="url"
          type="url"
          required
          defaultValue={currentUrl}
          className="min-w-56 flex-1 rounded border border-zinc-200 bg-white px-2 py-1 font-mono text-xs text-zinc-900 focus:border-blue-600 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
        />
        <button
          type="submit"
          disabled={isPending}
          className="rounded bg-blue-600 px-2 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {isPending ? "Saving..." : "Save"}
        </button>
        <button
          type="button"
          onClick={() => setEditing(false)}
          className="rounded border border-zinc-200 px-2 py-1 text-xs text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
        >
          Cancel
        </button>
      </div>
      {state.error ? (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
