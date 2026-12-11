import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { CopyButton } from "@/components/CopyButton";
import { truncateId } from "@/components/format";
import { Timestamp } from "@/components/Timestamp";
import { getDb } from "@/server/db";
import { listSources } from "@/server/sources/service";
import { CreateSourceForm } from "./create-source-form";

export const metadata: Metadata = {
  title: "Sources - hookrelay",
};

async function getOriginFromHeaders(): Promise<string> {
  const hdrs = await headers();
  const host = hdrs.get("x-forwarded-host") ?? hdrs.get("host");
  const proto = hdrs.get("x-forwarded-proto") ?? "http";
  return host ? `${proto}://${host}` : "";
}

async function SourcesTable() {
  const [sources, origin] = await Promise.all([
    listSources(getDb()),
    getOriginFromHeaders(),
  ]);

  if (sources.length === 0) {
    return (
      <div className="px-6 py-8">
        <p className="text-sm text-zinc-700 dark:text-zinc-300">
          No sources configured. Create a source above or seed the demo source:
        </p>
        <pre className="mt-2 overflow-x-auto rounded border border-zinc-200 bg-zinc-100 px-3 py-2 font-mono text-xs text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
          npm run db:seed
        </pre>
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left">
        <thead className="sticky top-0 border-b border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
          <tr className="h-9">
            <th className="px-4 font-medium">Name</th>
            <th className="px-4 font-medium">ID</th>
            <th className="px-4 font-medium">Scheme</th>
            <th className="px-4 font-medium">Ingest URL</th>
            <th className="px-4 font-medium">Destinations</th>
            <th className="px-4 font-medium">Events</th>
            <th className="px-4 font-medium">Created</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-200 bg-white dark:divide-zinc-800 dark:bg-zinc-950">
          {sources.map((source) => {
            const ingestPath = `/api/ingest/${source.slug}`;
            const ingestUrl = origin ? `${origin}${ingestPath}` : ingestPath;

            return (
              <tr
                key={source.id}
                className="h-10 hover:bg-zinc-50 dark:hover:bg-zinc-900/60"
              >
                <td className="px-4 text-sm font-medium">
                  <Link
                    href={`/sources/${source.id}`}
                    className="text-blue-600 hover:underline dark:text-blue-400"
                  >
                    {source.name}
                  </Link>
                </td>
                <td className="px-4 font-mono text-xs text-zinc-500 dark:text-zinc-400">
                  <span title={source.id}>{truncateId(source.id)}</span>
                </td>
                <td className="px-4 font-mono text-xs text-zinc-700 dark:text-zinc-300">
                  {source.scheme}
                </td>
                <td className="px-4">
                  <div className="flex items-center gap-2">
                    <code className="font-mono text-xs text-zinc-700 dark:text-zinc-300">
                      {ingestPath}
                    </code>
                    <CopyButton value={ingestUrl} />
                  </div>
                </td>
                <td className="px-4 font-mono text-xs text-zinc-700 dark:text-zinc-300">
                  {source._count.destinations}
                </td>
                <td className="px-4 font-mono text-xs text-zinc-700 dark:text-zinc-300">
                  {source._count.events}
                </td>
                <td className="px-4">
                  <Timestamp date={source.createdAt} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function SourcesPage() {
  return (
    <div className="flex min-h-full flex-col">
      <header className="border-b border-zinc-200 bg-white px-6 py-3 dark:border-zinc-800 dark:bg-zinc-900">
        <h1 className="text-base font-semibold">Sources</h1>
      </header>

      <CreateSourceForm />

      <Suspense
        fallback={
          <div className="px-6 py-6 text-xs text-zinc-500 dark:text-zinc-400">
            Loading sources...
          </div>
        }
      >
        <SourcesTable />
      </Suspense>
    </div>
  );
}
