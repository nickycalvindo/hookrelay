import { formatRelativeTime, formatUtcTimestamp } from "./format";

export function Timestamp({ date }: { date: Date | string }) {
  const d = typeof date === "string" ? new Date(date) : date;
  return (
    <time
      dateTime={d.toISOString()}
      title={formatRelativeTime(d)}
      className="font-mono text-xs text-zinc-600 dark:text-zinc-400"
    >
      {formatUtcTimestamp(d)}
    </time>
  );
}
