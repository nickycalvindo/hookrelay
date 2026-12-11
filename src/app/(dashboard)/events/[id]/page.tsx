import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CopyButton } from "@/components/CopyButton";
import { truncateId } from "@/components/format";
import { Timestamp } from "@/components/Timestamp";
import { getDb } from "@/server/db";
import { getEventDetail } from "@/server/events/queries";
import { ReplayButton } from "../replay-button";

export const metadata: Metadata = {
  title: "Event detail - hookrelay",
};

function normalizeHeaders(value: unknown): Array<[string, string]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return [];
  }
  return Object.entries(value as Record<string, unknown>)
    .map(([key, val]): [string, string] => [
      key,
      typeof val === "string" ? val : JSON.stringify(val),
    ])
    .sort(([a], [b]) => a.localeCompare(b));
}

function formatBody(body: Uint8Array): {
  display: string;
  rawText: string;
  byteLength: number;
  isJson: boolean;
} {
  const buffer = Buffer.from(body);
  const rawText = buffer.toString("utf8");
  try {
    const parsed: unknown = JSON.parse(rawText);
    return {
      display: JSON.stringify(parsed, null, 2),
      rawText,
      byteLength: buffer.byteLength,
      isJson: true,
    };
  } catch {
    return {
      display: rawText,
      rawText,
      byteLength: buffer.byteLength,
      isJson: false,
    };
  }
}

function DeliveryStatusDot({
  status,
}: {
  status: "PENDING" | "SUCCEEDED" | "DEAD";
}) {
  if (status === "SUCCEEDED") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-green-600 dark:text-green-400">
        <span className="h-1.5 w-1.5 rounded-full bg-green-600 dark:bg-green-400" />
        SUCCEEDED
      </span>
    );
  }
  if (status === "PENDING") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-600 dark:bg-amber-400" />
        PENDING
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
      <span className="h-1.5 w-1.5 rounded-full bg-red-600 dark:bg-red-400" />
      DEAD
    </span>
  );
}

async function EventDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const event = await getEventDetail(getDb(), id);
  if (!event) {
    notFound();
  }

  const headerRows = normalizeHeaders(event.headers);
  const formattedBody = formatBody(event.body);

  return (
    <div className="flex flex-col">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-white px-6 py-3 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-center gap-2 text-sm">
          <Link
            href="/"
            className="text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
          >
            Events
          </Link>
          <span className="text-zinc-400">/</span>
          <h1 className="font-mono text-base font-semibold" title={event.id}>
            {truncateId(event.id)}
          </h1>
          <CopyButton value={event.id} />
        </div>
        <div className="text-xs text-zinc-500 dark:text-zinc-400">
          Received <Timestamp date={event.receivedAt} />
        </div>
      </header>

      <div className="grid grid-cols-1 divide-y divide-zinc-200 border-b border-zinc-200 lg:grid-cols-2 lg:divide-x lg:divide-y-0 dark:divide-zinc-800 dark:border-zinc-800">
        <section className="flex flex-col gap-5 p-6">
          <div>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              Metadata
            </h2>
            <dl className="divide-y divide-zinc-200 border border-zinc-200 text-xs dark:divide-zinc-800 dark:border-zinc-800">
              <div className="grid grid-cols-3 px-3 py-2">
                <dt className="text-zinc-500 dark:text-zinc-400">Event ID</dt>
                <dd className="col-span-2 flex items-center gap-2 font-mono">
                  <span>{event.id}</span>
                  <CopyButton value={event.id} />
                </dd>
              </div>
              <div className="grid grid-cols-3 px-3 py-2">
                <dt className="text-zinc-500 dark:text-zinc-400">Source</dt>
                <dd className="col-span-2">
                  <Link
                    href={`/sources/${event.source.id}`}
                    className="text-blue-600 hover:underline dark:text-blue-400"
                  >
                    {event.source.name}
                  </Link>{" "}
                  <span className="font-mono text-zinc-500">
                    ({event.source.slug})
                  </span>
                </dd>
              </div>
              <div className="grid grid-cols-3 px-3 py-2">
                <dt className="text-zinc-500 dark:text-zinc-400">
                  Verification
                </dt>
                <dd className="col-span-2 font-mono">{event.verification}</dd>
              </div>
              <div className="grid grid-cols-3 px-3 py-2">
                <dt className="text-zinc-500 dark:text-zinc-400">External ID</dt>
                <dd className="col-span-2 font-mono">
                  {event.externalId ?? "\u2014"}
                </dd>
              </div>
              <div className="grid grid-cols-3 px-3 py-2">
                <dt className="text-zinc-500 dark:text-zinc-400">
                  Content-Type
                </dt>
                <dd className="col-span-2 font-mono">
                  {event.contentType ?? "\u2014"}
                </dd>
              </div>
            </dl>
          </div>

          <div>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              Headers ({headerRows.length})
            </h2>
            {headerRows.length === 0 ? (
              <p className="text-xs text-zinc-500">
                No allow-listed headers recorded.
              </p>
            ) : (
              <dl className="divide-y divide-zinc-200 border border-zinc-200 font-mono text-xs dark:divide-zinc-800 dark:border-zinc-800">
                {headerRows.map(([key, value]) => (
                  <div
                    key={key}
                    className="grid grid-cols-3 gap-2 px-3 py-1.5"
                  >
                    <dt className="break-all text-zinc-500 dark:text-zinc-400">
                      {key}
                    </dt>
                    <dd className="col-span-2 break-all text-zinc-800 dark:text-zinc-200">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        </section>

        <section className="flex flex-col p-6">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              Body ({formattedBody.byteLength} bytes
              {formattedBody.isJson ? ", JSON" : ", raw"})
            </h2>
            <CopyButton value={formattedBody.rawText} />
          </div>
          <pre className="max-h-96 overflow-auto rounded border border-zinc-200 bg-zinc-50 p-3 font-mono text-xs text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
            {formattedBody.display || "(empty body)"}
          </pre>
        </section>
      </div>

      <section className="p-6">
        <h2 className="mb-3 text-sm font-semibold">
          Deliveries ({event.deliveries.length})
        </h2>

        {event.deliveries.length === 0 ? (
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {event.verification === "FAILED"
              ? "Signature verification failed. Rejected events are stored for inspection and never fanned out."
              : "No deliveries created (the source had no enabled destinations at ingest time)."}
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            {event.deliveries.map((delivery) => {
              const canReplay =
                delivery.status !== "PENDING" && delivery.destination.enabled;

              return (
                <div
                  key={delivery.id}
                  className="rounded border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 bg-zinc-50 px-4 py-2.5 dark:border-zinc-800 dark:bg-zinc-900">
                    <div className="flex flex-wrap items-center gap-3">
                      <DeliveryStatusDot status={delivery.status} />
                      <span
                        className="font-mono text-xs text-zinc-500"
                        title={delivery.id}
                      >
                        {truncateId(delivery.id)}
                      </span>
                      <code className="break-all font-mono text-xs text-zinc-800 dark:text-zinc-200">
                        {delivery.destination.url}
                      </code>
                      {!delivery.destination.enabled ? (
                        <span className="text-xs text-zinc-500">(disabled)</span>
                      ) : null}
                      {delivery.replayOfId ? (
                        <span
                          className="font-mono text-xs text-zinc-500"
                          title={delivery.replayOfId}
                        >
                          replay of {truncateId(delivery.replayOfId)}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="font-mono text-xs text-zinc-500">
                        {delivery.attemptCount} attempt
                        {delivery.attemptCount === 1 ? "" : "s"}
                      </span>
                      {delivery.status !== "PENDING" ? (
                        <ReplayButton
                          deliveryId={delivery.id}
                          eventId={event.id}
                          destinationUrl={delivery.destination.url}
                          disabled={!canReplay}
                        />
                      ) : (
                        <span className="text-xs text-zinc-500">
                          Next: <Timestamp date={delivery.nextAttemptAt} />
                        </span>
                      )}
                    </div>
                  </div>

                  {delivery.lastError ? (
                    <div className="border-b border-zinc-200 px-4 py-2 text-xs text-red-600 dark:border-zinc-800 dark:text-red-400">
                      {delivery.lastError}
                    </div>
                  ) : null}

                  {delivery.attempts.length === 0 ? (
                    <div className="px-4 py-3 text-xs text-zinc-500">
                      Waiting for worker to claim delivery.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-left">
                        <thead className="border-b border-zinc-200 bg-zinc-50/50 text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-400">
                          <tr className="h-8">
                            <th className="px-4 font-medium">#</th>
                            <th className="px-4 font-medium">Started</th>
                            <th className="px-4 font-medium">Status</th>
                            <th className="px-4 font-medium">Duration</th>
                            <th className="px-4 font-medium">
                              Response / Error
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                          {delivery.attempts.map((attempt) => (
                            <tr key={attempt.id} className="h-9 align-top">
                              <td className="px-4 py-2 font-mono text-xs text-zinc-500">
                                {attempt.number}
                              </td>
                              <td className="px-4 py-2">
                                <Timestamp date={attempt.startedAt} />
                              </td>
                              <td className="px-4 py-2 font-mono text-xs">
                                {attempt.responseStatus ?? "\u2014"}
                              </td>
                              <td className="px-4 py-2 font-mono text-xs text-zinc-600 dark:text-zinc-400">
                                {attempt.durationMs}ms
                              </td>
                              <td className="px-4 py-2 font-mono text-xs">
                                {attempt.error ? (
                                  <span className="text-red-600 dark:text-red-400">
                                    {attempt.error}
                                  </span>
                                ) : attempt.responseBody ? (
                                  <pre className="max-h-24 overflow-auto whitespace-pre-wrap break-all text-zinc-700 dark:text-zinc-300">
                                    {attempt.responseBody}
                                  </pre>
                                ) : (
                                  <span className="text-zinc-400">&mdash;</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export default function EventDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="px-6 py-6 text-xs text-zinc-500 dark:text-zinc-400">
          Loading event...
        </div>
      }
    >
      <EventDetailContent params={params} />
    </Suspense>
  );
}