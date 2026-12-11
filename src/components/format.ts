export function formatUtcTimestamp(input: Date | string): string {
  const date = typeof input === "string" ? new Date(input) : input;
  const iso = date.toISOString();
  // Convert 2026-12-11T08:14:03.123Z -> 2026-12-11 08:14:03Z
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)}Z`;
}

export function formatRelativeTime(
  input: Date | string,
  nowMs: number = Date.now(),
): string {
  const date = typeof input === "string" ? new Date(input) : input;
  const diffSec = Math.round((nowMs - date.getTime()) / 1000);
  const absSec = Math.abs(diffSec);
  const suffix = diffSec >= 0 ? "ago" : "from now";

  if (absSec < 5) {
    return "just now";
  }
  if (absSec < 60) {
    return `${absSec}s ${suffix}`;
  }
  const absMin = Math.floor(absSec / 60);
  if (absMin < 60) {
    return `${absMin}m ${suffix}`;
  }
  const absHours = Math.floor(absMin / 60);
  if (absHours < 24) {
    return `${absHours}h ${suffix}`;
  }
  const absDays = Math.floor(absHours / 24);
  return `${absDays}d ${suffix}`;
}

export function truncateId(id: string, length: number = 8): string {
  return id.length > length ? id.slice(0, length) : id;
}
