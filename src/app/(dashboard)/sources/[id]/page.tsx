import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ConfirmForm } from "@/components/ConfirmForm";
import { CopyButton } from "@/components/CopyButton";
import { truncateId } from "@/components/format";
import { SecretValue } from "@/components/SecretValue";
import { StatusBadge } from "@/components/StatusBadge";
import { Timestamp } from "@/components/Timestamp";
import { getDb } from "@/server/db";
import { getSourceById } from "@/server/sources/service";
import {
  deleteDestinationAction,
  deleteSourceAction,
  rotateDestinationSecretAction,
  rotateSourceSecretAction,
  toggleDestinationAction,
} from "../actions";
import {
  CreateDestinationForm,
  EditDestinationUrlForm,
} from "./destination-forms";

export const metadata: Metadata = {
  title: "Source detail - hookrelay",
};

async function getOriginFromHeaders(): Promise<string> {
  const hdrs = await headers();
  const host = hdrs.get("x-forwarded-host") ?? hdrs.get("host");
  const proto = hdrs.get("x-forwarded-proto") ?? "http";
  return host ? `${proto}://${host}` : "http://localhost:3000";
}

async function SourceDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [source, origin] = await Promise.all([
    getSourceById(getDb(), id),
    getOriginFromHeaders(),
  ]);

  if (!source) {
    notFound();
  }

  const ingestUrl = `${origin}/api/ingest/${source.slug}`;
  const testCommand = `npm run send-test-event -- --slug ${source.slug}`;

  return (
    <div className="flex min-h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 bg-white px-6 py-3 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-center gap-2">
          <Link
            href="/sources"
            className="text-xs text-blue-600 hover:underline dark:text-blue-400"
          >
            Sources
          </Link>
          <span className="text-xs text-zinc-400">/</span>
          <h1 className="text-base font-semibold">{source.name}</h1>
          <span
            title={source.id}
            className="font-mono text-xs text-zinc-500 dark:text-zinc-400"
          >
            {truncateId(source.id)}
          </span>
        </div>

        <ConfirmForm
          action={deleteSourceAction}
          confirmMessage={`Delete source "${source.name}" and all its destinations, events, and deliveries?`}
        >
          <input type="hidden" name="sourceId" value={source.id} />
          <button
            type="submit"
            className="rounded border border-zinc-200 px-2.5 py-1 text-xs text-red-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-red-400 dark:hover:bg-zinc-800"
          >
            Delete source
          </button>
        </ConfirmForm>
      </header>

      <section className="border-b border-zinc-200 bg-white px-6 py-4 dark:border-zinc-800 dark:bg-zinc-950">
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-zinc-500 dark:text-zinc-400">
              Ingest URL
            </dt>
            <dd className="mt-1 flex flex-wrap items-center gap-2">
              <code className="break-all font-mono text-xs text-zinc-900 dark:text-zinc-100">
                {ingestUrl}
              </code>
              <CopyButton value={ingestUrl} />
            </dd>
          </div>

          <div>
            <dt className="text-xs text-zinc-500 dark:text-zinc-400">
              Verification scheme
            </dt>
            <dd className="mt-1 font-mono text-xs text-zinc-900 dark:text-zinc-100">
              {source.scheme}
            </dd>
          </div>

          <div>
            <dt className="text-xs text-zinc-500 dark:text-zinc-400">
              Inbound signing secret
            </dt>
            <dd className="mt-1 flex flex-wrap items-center gap-2">
              <SecretValue value={source.signingSecret} />
              {source.scheme !== "NONE" ? (
                <ConfirmForm
                  action={rotateSourceSecretAction}
                  confirmMessage="Rotate this source's signing secret? Existing webhook senders using the old secret will fail verification until updated."
                >
                  <input type="hidden" name="sourceId" value={source.id} />
                  <button
                    type="submit"
                    className="rounded border border-zinc-200 px-2 py-0.5 text-xs text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    Rotate
                  </button>
                </ConfirmForm>
              ) : null}
            </dd>
          </div>

          <div>
            <dt className="text-xs text-zinc-500 dark:text-zinc-400">
              Created / Events received
            </dt>
            <dd className="mt-1 flex items-center gap-3">
              <Timestamp date={source.createdAt} />
              <span className="font-mono text-xs text-zinc-700 dark:text-zinc-300">
                {source._count.events} events
              </span>
            </dd>
          </div>
        </dl>

        <div className="mt-4 border-t border-zinc-200 pt-3 dark:border-zinc-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              Send a signed test event from CLI:
            </span>
            <CopyButton value={testCommand} />
          </div>
          <pre className="mt-1.5 overflow-x-auto rounded border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-xs text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
            {testCommand}
          </pre>
        </div>
      </section>

      <div className="border-b border-zinc-200 bg-zinc-50 px-6 py-2 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-sm font-semibold">
          Destinations ({source.destinations.length})
        </h2>
      </div>

      <CreateDestinationForm sourceId={source.id} />

      {source.destinations.length === 0 ? (
        <div className="px-6 py-6 text-xs text-zinc-600 dark:text-zinc-400">
          No destinations configured for this source. Add a target URL above to
          begin forwarding verified events.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 border-b border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
              <tr className="h-9">
                <th className="px-4 font-medium">ID</th>
                <th className="px-4 font-medium">Target URL</th>
                <th className="px-4 font-medium">Status</th>
                <th className="px-4 font-medium">Outgoing signing secret</th>
                <th className="px-4 font-medium">Created</th>
                <th className="px-4 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 bg-white dark:divide-zinc-800 dark:bg-zinc-950">
              {source.destinations.map((dest) => (
                <tr
                  key={dest.id}
                  className="min-h-10 hover:bg-zinc-50 dark:hover:bg-zinc-900/60"
                >
                  <td className="px-4 py-2 font-mono text-xs text-zinc-500 dark:text-zinc-400">
                    <span title={dest.id}>{truncateId(dest.id)}</span>
                  </td>
                  <td className="px-4 py-2">
                    <EditDestinationUrlForm
                      destinationId={dest.id}
                      currentUrl={dest.url}
                    />
                  </td>
                  <td className="px-4 py-2">
                    <StatusBadge
                      label={dest.enabled ? "ENABLED" : "DISABLED"}
                      tone={dest.enabled ? "green" : "zinc"}
                    />
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <SecretValue value={dest.signingSecret} />
                      <ConfirmForm
                        action={rotateDestinationSecretAction}
                        confirmMessage="Rotate this destination's outgoing signing secret?"
                      >
                        <input
                          type="hidden"
                          name="destinationId"
                          value={dest.id}
                        />
                        <button
                          type="submit"
                          className="rounded border border-zinc-200 px-2 py-0.5 text-xs text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                        >
                          Rotate
                        </button>
                      </ConfirmForm>
                    </div>
                  </td>
                  <td className="px-4 py-2">
                    <Timestamp date={dest.createdAt} />
                  </td>
                  <td className="px-4 py-2">
                    <div className="flex items-center gap-2">
                      <form action={toggleDestinationAction}>
                        <input
                          type="hidden"
                          name="destinationId"
                          value={dest.id}
                        />
                        <input
                          type="hidden"
                          name="enabled"
                          value={dest.enabled ? "false" : "true"}
                        />
                        <button
                          type="submit"
                          className="rounded border border-zinc-200 px-2 py-0.5 text-xs text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                        >
                          {dest.enabled ? "Disable" : "Enable"}
                        </button>
                      </form>

                      <ConfirmForm
                        action={deleteDestinationAction}
                        confirmMessage={`Delete destination ${dest.url}?`}
                      >
                        <input
                          type="hidden"
                          name="destinationId"
                          value={dest.id}
                        />
                        <button
                          type="submit"
                          className="rounded border border-zinc-200 px-2 py-0.5 text-xs text-red-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-red-400 dark:hover:bg-zinc-800"
                        >
                          Delete
                        </button>
                      </ConfirmForm>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function SourceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="px-6 py-6 text-xs text-zinc-500 dark:text-zinc-400">
          Loading source...
        </div>
      }
    >
      <SourceDetailContent params={params} />
    </Suspense>
  );
}
