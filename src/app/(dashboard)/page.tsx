import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { truncateId } from "@/components/format";
import { Timestamp } from "@/components/Timestamp";
import { getDb } from "@/server/db";
import { listEvents } from "@/server/events/queries";
import { listSources } from "@/server/sources/service";

export const metadata: Metadata = {
  title: "Events - hookrelay",
};

type SearchParams = Record<string, string | string[] | undefined>;

const VERIFICATION_OPTIONS = ["VERIFIED", "FAILED", "SKIPPED"] as const;
const DELIVERY_STATUS_OPTIONS = ["PENDING", "SUCCEEDED", "DEAD"] as const;

type VerificationOption = (typeof VERIFICATION_OPTIONS)[number];
type DeliveryStatusOption = (typeof DELIVERY_STATUS_OPTIONS)[number];

function nonEmpty(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

function parseVerification(
  value: string | undefined,
): VerificationOption | undefined {
  return VERIFICATION_OPTIONS.find((item) => item === value);
}

function parseDeliveryStatus(
  value: string | undefined,
): DeliveryStatusOption | undefined {
  return DELIVERY_STATUS_OPTIONS.find((item) => item === value);
}

function VerificationText({
  verification,
}: {
  verification: VerificationOption;
}) {
  if (verification === "VERIFIED") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-green-600 dark:text-green-400">
        <span className="h-1.5 w-1.5 rounded-full bg-green-600 dark:bg-green-400" />
        VERIFIED
      </span>
    );
  }
  if (verification === "FAILED") {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
        <span className="h-1.5 w-1.5 rounded-full bg-zinc-500 dark:bg-zinc-400" />
        FAILED verification
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
      <span className="h-1.5 w-1.5 rounded-full bg-zinc-400 dark:bg-zinc-500" />
      SKIPPED
    </span>
  );
}

function DeliverySummary({
  verification,
  deliveries,
}: {
  verification: VerificationOption;
  deliveries: Array<{ id: string; status: DeliveryStatusOption }>;
}) {
  if (verification === "FAILED") {
    return <span className="text-xs text-zinc-400">&mdash;</span>;
  }
  if (deliveries.length === 0) {
    return <span className="text-xs text-zinc-500">0 destinations</span>;
  }

  let succeeded = 0;
  let pending = 0;
  let dead = 0;
  for (const delivery of deliveries) {
    if (delivery.status === "SUCCEEDED") succeeded += 1;
    else if (delivery.status === "PENDING") pending += 1;
    else dead += 1;
  }

  return (
    <div className="flex flex-wrap items-center gap-3 text-xs font-medium">
      {succeeded > 0 ? (
        <span className="inline-flex items-center gap-1.5 text-green-600 dark:text-green-400">
          <span className="h-1.5 w-1.5 rounded-full bg-green-600 dark:bg-green-400" />
          {succeeded} SUCCEEDED
        </span>
      ) : null}
      {pending > 0 ? (
        <span className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-600 dark:bg-amber-400" />
          {pending} PENDING
        </span>
      ) : null}
      {dead > 0 ? (
        <span className="inline-flex items-center gap-1.5 text-red-600 dark:text-red-400">
          <span className="h-1.5 w-1.5 rounded-full bg-red-600 dark:bg-red-400" />
          {dead} DEAD
        </span>
      ) : null}
    </div>
  );
}

function buildQueryString(params: {
  sourceId?: string;
  verification?: string;
  deliveryStatus?: string;
  cursor?: string;
}): string {
  const sp = new URLSearchParams();
  if (params.sourceId) sp.set("sourceId", params.sourceId);
  if (params.verification) sp.set("verification", params.verification);
  if (params.deliveryStatus) sp.set("deliveryStatus", params.deliveryStatus);
  if (params.cursor) sp.set("cursor", params.cursor);
  const query = sp.toString();
  return query ? `/?${query}` : "/";
}

async function EventsContent({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const sp = await searchParams;
  const sourceId = nonEmpty(sp.sourceId);
  const verification = parseVerification(nonEmpty(sp.verification));
  const deliveryStatus = parseDeliveryStatus(nonEmpty(sp.deliveryStatus));
  const cursor = nonEmpty(sp.cursor);

  const db = getDb();
  const [sources, eventsResult] = await Promise.all([
    listSources(db),
    listEvents(db, {
      sourceId,
      verification,
      deliveryStatus,
      cursor,
    }),
  ]);

  const hasFilters = Boolean(sourceId || verification || deliveryStatus);

  return (
    <>
      <form
        method="GET"
        action="/"
        className="flex flex-wrap items-end gap-3 border-b border-zinc-200 bg-zinc-50 px-6 py-3 dark:border-zinc-800 dark:bg-zinc-900/50"
      >
        <label className="flex flex-col gap-1 text-xs text-zinc-600 dark:text-zinc-400">
          Source
          <select
            name="sourceId"
            defaultValue={sourceId ?? ""}
            className="h-8 rounded border border-zinc-300 bg-white px-2 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          >
            <option value="">All sources</option>
            {sources.map((source) => (
              <option key={source.id} value={source.id}>
                {source.name} ({source.slug})
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs text-zinc-600 dark:text-zinc-400">
          Verification
          <select
            name="verification"
            defaultValue={verification ?? ""}
            className="h-8 rounded border border-zinc-300 bg-white px-2 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          >
            <option value="">All</option>
            {VERIFICATION_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs text-zinc-600 dark:text-zinc-400">
          Delivery status
          <select
            name="deliveryStatus"
            defaultValue={deliveryStatus ?? ""}
            className="h-8 rounded border border-zinc-300 bg-white px-2 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          >
            <option value="">All</option>
            {DELIVERY_STATUS_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </label>

        <button
          type="submit"
          className="h-8 rounded bg-blue-600 px-3 text-xs font-medium text-white hover:bg-blue-700"
        >
          Apply
        </button>

        {hasFilters || cursor ? (
          <Link
            href="/"
            className="flex h-8 items-center rounded border border-zinc-300 px-3 text-xs text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            Reset
          </Link>
        ) : null}
      </form>

      {!eventsResult.ok ? (
        <div className="px-6 py-6 text-sm text-red-600 dark:text-red-400">
          {eventsResult.error}
        </div>
      ) : eventsResult.data.items.length === 0 ? (
        <div className="px-6 py-8">
          <p className="text-sm text-zinc-700 dark:text-zinc-300">
            {hasFilters
              ? "No events match the current filters."
              : "No events received yet. Send a signed test event with:"}
          </p>
          {!hasFilters ? (
            <pre className="mt-2 overflow-x-auto rounded border border-zinc-200 bg-zinc-100 px-3 py-2 font-mono text-xs text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
              npm run send-test-event
            </pre>
          ) : null}
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 border-b border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
                <tr className="h-9">
                  <th className="px-4 font-medium">Event ID</th>
                  <th className="px-4 font-medium">Source</th>
                  <th className="px-4 font-medium">External ID</th>
                  <th className="px-4 font-medium">Verification</th>
                  <th className="px-4 font-medium">Deliveries</th>
                  <th className="px-4 font-medium">Received</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 bg-white dark:divide-zinc-800 dark:bg-zinc-950">
                {eventsResult.data.items.map((event) => (
                  <tr
                    key={event.id}
                    className="h-10 hover:bg-zinc-50 dark:hover:bg-zinc-900/60"
                  >
                    <td className="px-4 font-mono text-xs">
                      <Link
                        href={`/events/${event.id}`}
                        title={event.id}
                        className="text-blue-600 hover:underline dark:text-blue-400"
                      >
                        {truncateId(event.id)}
                      </Link>
                    </td>
                    <td className="px-4 text-sm">
                      <Link
                        href={`/sources/${event.source.id}`}
                        className="text-zinc-900 hover:text-blue-600 hover:underline dark:text-zinc-100 dark:hover:text-blue-400"
                      >
                        {event.source.name}
                      </Link>
                    </td>
                    <td className="px-4 font-mono text-xs text-zinc-600 dark:text-zinc-400">
                      {event.externalId ? (
                        <span title={event.externalId}>
                          {truncateId(event.externalId)}
                        </span>
                      ) : (
                        "\u2014"
                      )}
                    </td>
                    <td className="px-4">
                      <VerificationText verification={event.verification} />
                    </td>
                    <td className="px-4">
                      <DeliverySummary
                        verification={event.verification}
                        deliveries={event.deliveries}
                      />
                    </td>
                    <td className="px-4">
                      <Timestamp date={event.receivedAt} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {cursor || eventsResult.data.nextCursor ? (
            <div className="flex items-center justify-between border-t border-zinc-200 px-6 py-3 text-xs dark:border-zinc-800">
              <div>
                {cursor ? (
                  <Link
                    href={buildQueryString({
                      sourceId,
                      verification,
                      deliveryStatus,
                    })}
                    className="text-blue-600 hover:underline dark:text-blue-400"
                  >
                    Back to latest
                  </Link>
                ) : null}
              </div>
              <div>
                {eventsResult.data.nextCursor ? (
                  <Link
                    href={buildQueryString({
                      sourceId,
                      verification,
                      deliveryStatus,
                      cursor: eventsResult.data.nextCursor,
                    })}
                    className="rounded border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    Older events
                  </Link>
                ) : null}
              </div>
            </div>
          ) : null}
        </>
      )}
    </>
  );
}

export default function EventsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  return (
    <div className="flex min-h-full flex-col">
      <header className="border-b border-zinc-200 bg-white px-6 py-3 dark:border-zinc-800 dark:bg-zinc-900">
        <h1 className="text-base font-semibold">Events</h1>
      </header>

      <Suspense
        fallback={
          <div className="px-6 py-6 text-xs text-zinc-500 dark:text-zinc-400">
            Loading events...
          </div>
        }
      >
        <EventsContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}