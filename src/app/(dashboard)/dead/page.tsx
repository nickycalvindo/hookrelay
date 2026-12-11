import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { truncateId } from "@/components/format";
import { Timestamp } from "@/components/Timestamp";
import { getDb } from "@/server/db";
import { listDeadDeliveries } from "@/server/events/queries";
import { ReplayButton } from "../events/replay-button";

export const metadata: Metadata = {
  title: "Dead letters - hookrelay",
};

type SearchParams = Record<string, string | string[] | undefined>;

function nonEmpty(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

async function DeadDeliveriesTable({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const sp = await searchParams;
  const cursor = nonEmpty(sp.cursor);

  const result = await listDeadDeliveries(getDb(), { cursor });

  if (!result.ok) {
    return (
      <div className="px-6 py-6 text-sm text-red-600 dark:text-red-400">
        {result.error}
      </div>
    );
  }

  if (result.data.items.length === 0) {
    return (
      <div className="px-6 py-8">
        <p className="text-sm text-zinc-700 dark:text-zinc-300">
          No dead deliveries. Deliveries land here after a permanent 4xx
          response or when all 8 retry attempts are exhausted.
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 border-b border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
            <tr className="h-9">
              <th className="px-4 font-medium">Delivery</th>
              <th className="px-4 font-medium">Event</th>
              <th className="px-4 font-medium">Source</th>
              <th className="px-4 font-medium">Destination</th>
              <th className="px-4 font-medium">Attempts</th>
              <th className="px-4 font-medium">Last error</th>
              <th className="px-4 font-medium">Failed at</th>
              <th className="px-4 text-right font-medium">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 bg-white dark:divide-zinc-800 dark:bg-zinc-950">
            {result.data.items.map((delivery) => (
              <tr
                key={delivery.id}
                className="h-10 hover:bg-zinc-50 dark:hover:bg-zinc-900/60"
              >
                <td className="px-4 font-mono text-xs text-zinc-700 dark:text-zinc-300">
                  <span title={delivery.id}>{truncateId(delivery.id)}</span>
                  {delivery._count.replays > 0 ? (
                    <span className="ml-2 text-zinc-400">
                      ({delivery._count.replays}x replayed)
                    </span>
                  ) : null}
                </td>
                <td className="px-4 font-mono text-xs">
                  <Link
                    href={`/events/${delivery.event.id}`}
                    title={delivery.event.id}
                    className="text-blue-600 hover:underline dark:text-blue-400"
                  >
                    {truncateId(delivery.event.id)}
                  </Link>
                </td>
                <td className="px-4 text-sm text-zinc-800 dark:text-zinc-200">
                  {delivery.event.source.name}
                </td>
                <td className="px-4 font-mono text-xs text-zinc-700 dark:text-zinc-300">
                  <span className="break-all">{delivery.destination.url}</span>
                  {!delivery.destination.enabled ? (
                    <span className="ml-1 text-zinc-400">(disabled)</span>
                  ) : null}
                </td>
                <td className="px-4 font-mono text-xs text-zinc-700 dark:text-zinc-300">
                  {delivery.attemptCount}
                </td>
                <td className="max-w-xs truncate px-4 text-xs text-red-600 dark:text-red-400">
                  <span title={delivery.lastError ?? undefined}>
                    {delivery.lastError ?? "\u2014"}
                  </span>
                </td>
                <td className="px-4">
                  {delivery.completedAt ? (
                    <Timestamp date={delivery.completedAt} />
                  ) : (
                    <span className="text-xs text-zinc-400">&mdash;</span>
                  )}
                </td>
                <td className="px-4 text-right">
                  <ReplayButton
                    deliveryId={delivery.id}
                    eventId={delivery.event.id}
                    destinationUrl={delivery.destination.url}
                    disabled={!delivery.destination.enabled}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {cursor || result.data.nextCursor ? (
        <div className="flex items-center justify-between border-t border-zinc-200 px-6 py-3 text-xs dark:border-zinc-800">
          <div>
            {cursor ? (
              <Link
                href="/dead"
                className="text-blue-600 hover:underline dark:text-blue-400"
              >
                Back to latest
              </Link>
            ) : null}
          </div>
          <div>
            {result.data.nextCursor ? (
              <Link
                href={`/dead?cursor=${encodeURIComponent(result.data.nextCursor)}`}
                className="rounded border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                Older dead letters
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

export default function DeadLettersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  return (
    <div className="flex min-h-full flex-col">
      <header className="border-b border-zinc-200 bg-white px-6 py-3 dark:border-zinc-800 dark:bg-zinc-900">
        <h1 className="text-base font-semibold">Dead letters</h1>
      </header>

      <Suspense
        fallback={
          <div className="px-6 py-6 text-xs text-zinc-500 dark:text-zinc-400">
            Loading dead letters...
          </div>
        }
      >
        <DeadDeliveriesTable searchParams={searchParams} />
      </Suspense>
    </div>
  );
}