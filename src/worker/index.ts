import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { PrismaClient } from "@/generated/prisma/client";
import { getDb } from "@/server/db";
import {
  claimDueDeliveries,
  DEFAULT_CLAIM_BATCH_SIZE,
  DEFAULT_LEASE_SECONDS,
} from "@/server/delivery/claim";
import {
  dispatchDelivery,
  type DispatchOptions,
} from "@/server/delivery/dispatch";

export const DEFAULT_POLL_INTERVAL_MS = 1_000;
export const DEFAULT_HEARTBEAT_INTERVAL_MS = 30_000;

export interface WorkerOptions {
  db: PrismaClient;
  pollIntervalMs?: number;
  heartbeatIntervalMs?: number;
  batchSize?: number;
  leaseSeconds?: number;
  dispatchOptions?: DispatchOptions;
  log?: (message: string) => void;
}

export interface WorkerHandle {
  start(): void;
  stop(): Promise<void>;
  readonly inFlightCount: number;
  readonly isStopping: boolean;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };

    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export function createWorker(options: WorkerOptions): WorkerHandle {
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const heartbeatIntervalMs =
    options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
  const batchSize = options.batchSize ?? DEFAULT_CLAIM_BATCH_SIZE;
  const leaseSeconds = options.leaseSeconds ?? DEFAULT_LEASE_SECONDS;
  const log = options.log ?? ((msg: string) => console.log(msg));

  const abortController = new AbortController();
  const inFlight = new Set<Promise<void>>();

  let stopping = false;
  let started = false;
  let loopPromise: Promise<void> | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let processedTotal = 0;

  async function processOne(deliveryId: string): Promise<void> {
    try {
      await dispatchDelivery(options.db, deliveryId, options.dispatchOptions);
      processedTotal += 1;
    } catch (err: unknown) {
      log(
        `[worker] error dispatching delivery ${deliveryId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async function runLoop(): Promise<void> {
    while (!stopping) {
      try {
        const claimedIds = await claimDueDeliveries(options.db, {
          batchSize,
          leaseSeconds,
        });

        if (claimedIds.length > 0) {
          const batchPromises: Array<Promise<void>> = [];
          for (const id of claimedIds) {
            const p = processOne(id).finally(() => {
              inFlight.delete(p);
            });
            inFlight.add(p);
            batchPromises.push(p);
          }

          await Promise.allSettled(batchPromises);

          // If we filled a full batch and are not stopping, poll again immediately.
          if (!stopping && claimedIds.length === batchSize) {
            continue;
          }
        }
      } catch (err: unknown) {
        log(
          `[worker] poll cycle error: ${err instanceof Error ? err.message : String(err)}`,
        );
      }

      if (!stopping) {
        await sleep(pollIntervalMs, abortController.signal);
      }
    }

    if (inFlight.size > 0) {
      await Promise.allSettled([...inFlight]);
    }
  }

  return {
    get inFlightCount() {
      return inFlight.size;
    },
    get isStopping() {
      return stopping;
    },
    start() {
      if (started) {
        return;
      }
      started = true;

      if (heartbeatIntervalMs > 0) {
        heartbeatTimer = setInterval(() => {
          log(
            `[worker] heartbeat ok (inFlight=${inFlight.size}, processed=${processedTotal})`,
          );
        }, heartbeatIntervalMs);
        heartbeatTimer.unref();
      }

      loopPromise = runLoop();
    },
    async stop() {
      if (stopping) {
        await loopPromise;
        return;
      }
      stopping = true;
      abortController.abort();
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      await loopPromise;
    },
  };
}

async function runCli(): Promise<void> {
  const db = getDb();
  const worker = createWorker({ db });

  let shuttingDown = false;
  const handleSignal = (signal: NodeJS.Signals) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.log(`[worker] received ${signal}, finishing in-flight deliveries...`);
    void worker
      .stop()
      .then(() => db.$disconnect())
      .then(() => {
        console.log("[worker] shutdown complete");
        process.exit(0);
      })
      .catch((err: unknown) => {
        console.error("[worker] error during shutdown:", err);
        process.exit(1);
      });
  };

  process.on("SIGTERM", handleSignal);
  process.on("SIGINT", handleSignal);

  console.log("[worker] started");
  worker.start();
}

const isEntrypoint =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  void runCli();
}
