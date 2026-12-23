import { AsyncLocalStorage } from 'node:async_hooks';

type QueueEntry = () => void;

const globalForBg = globalThis as unknown as {
  __wardpravahBgStorage?: AsyncLocalStorage<true>;
  __wardpravahBg?: { active: number; queue: QueueEntry[] };
};

const bgStorage = (globalForBg.__wardpravahBgStorage ??= new AsyncLocalStorage<true>());

const rawConcurrency = Number(process.env.BG_CONCURRENCY);
const MAX_CONCURRENCY = Number.isFinite(rawConcurrency) && rawConcurrency >= 1 ? Math.floor(rawConcurrency) : 2;

const state = (globalForBg.__wardpravahBg ??= {
  active: 0,
  queue: [],
});

/** True when executing inside a `runInBg()` background job context. */
export function isInBg(): boolean {
  return bgStorage.getStore() === true;
}

function acquire(): Promise<void> {
  if (state.active < MAX_CONCURRENCY) {
    state.active += 1;
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    state.queue.push(resolve);
  });
}

function release() {
  const next = state.queue.shift();
  if (next) {
    // Hand the active slot directly to the next queued task so concurrency stays strictly bounded.
    next();
  } else {
    state.active = Math.max(0, state.active - 1);
  }
}

/**
 * Runs a background task (e.g. Next.js `after()` intake work) with bounded FIFO concurrency
 * inside an AsyncLocalStorage context so `db()` / `transaction()` transparently use `bgDb()`.
 */
export async function runInBg<T>(fn: () => Promise<T>): Promise<T> {
  await acquire();
  try {
    return await bgStorage.run(true, fn);
  } finally {
    release();
  }
}
