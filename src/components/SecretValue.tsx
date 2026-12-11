"use client";

import { useState } from "react";
import { CopyButton } from "./CopyButton";

export function SecretValue({ value }: { value: string }) {
  const [revealed, setRevealed] = useState(false);

  if (value.length === 0) {
    return (
      <span className="font-mono text-xs text-zinc-500 dark:text-zinc-400">
        None (verification disabled)
      </span>
    );
  }

  const masked =
    value.length > 10
      ? `${value.slice(0, 6)}${"•".repeat(16)}${value.slice(-4)}`
      : "•".repeat(16);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="break-all font-mono text-xs text-zinc-900 dark:text-zinc-100">
        {revealed ? value : masked}
      </code>
      <button
        type="button"
        onClick={() => setRevealed((prev) => !prev)}
        className="rounded border border-zinc-200 px-2 py-0.5 text-xs text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
      >
        {revealed ? "Hide" : "Reveal"}
      </button>
      <CopyButton value={value} />
    </div>
  );
}
