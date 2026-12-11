"use client";

import { useActionState } from "react";
import {
  replayDeliveryAction,
  type ReplayActionState,
} from "./actions";

interface ReplayButtonProps {
  deliveryId: string;
  eventId?: string;
  destinationUrl: string;
  disabled?: boolean;
}

export function ReplayButton({
  deliveryId,
  eventId,
  destinationUrl,
  disabled = false,
}: ReplayButtonProps) {
  const [state, formAction, isPending] = useActionState<
    ReplayActionState,
    FormData
  >(replayDeliveryAction, null);

  return (
    <div className="inline-flex flex-col items-end gap-1">
      <form
        action={formAction}
        onSubmit={(event) => {
          if (
            !window.confirm(
              `Replay this delivery to ${destinationUrl}? A new delivery will be queued without modifying history.`,
            )
          ) {
            event.preventDefault();
          }
        }}
      >
        <input type="hidden" name="deliveryId" value={deliveryId} />
        {eventId ? <input type="hidden" name="eventId" value={eventId} /> : null}
        <button
          type="submit"
          disabled={disabled || isPending}
          className="rounded border border-blue-600 bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:border-zinc-300 disabled:bg-zinc-200 disabled:text-zinc-500 dark:disabled:border-zinc-700 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-500"
        >
          {isPending ? "Replaying..." : "Replay"}
        </button>
      </form>
      {state && !state.ok ? (
        <span className="text-xs text-red-600 dark:text-red-400">
          {state.error}
        </span>
      ) : null}
      {state && state.ok ? (
        <span className="text-xs text-green-600 dark:text-green-400">
          Queued replay
        </span>
      ) : null}
    </div>
  );
}