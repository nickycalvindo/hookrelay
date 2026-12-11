export type StatusTone = "green" | "amber" | "red" | "zinc";

const TONE_CLASSES: Record<StatusTone, { dot: string; text: string }> = {
  green: {
    dot: "bg-green-600",
    text: "text-green-600 dark:text-green-500",
  },
  amber: {
    dot: "bg-amber-600",
    text: "text-amber-600 dark:text-amber-500",
  },
  red: {
    dot: "bg-red-600",
    text: "text-red-600 dark:text-red-500",
  },
  zinc: {
    dot: "bg-zinc-500",
    text: "text-zinc-500 dark:text-zinc-400",
  },
};

export function StatusBadge({
  label,
  tone,
}: {
  label: string;
  tone: StatusTone;
}) {
  const classes = TONE_CLASSES[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 font-mono text-xs ${classes.text}`}
    >
      <span
        aria-hidden="true"
        className={`inline-block h-1.5 w-1.5 rounded-full ${classes.dot}`}
      />
      <span>{label}</span>
    </span>
  );
}
