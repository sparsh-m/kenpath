import { sweepOverdueCases } from '@/lib/deadlines';

const DEFAULT_INTERVAL_MS = 60_000;
const g = globalThis as unknown as { __deadlineSweeperStarted?: boolean };

/** Starts the background overdue-deadline sweeper inside the Node server runtime (T3, D48). */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (!process.env.DATABASE_URL) return;
  if (g.__deadlineSweeperStarted) return;
  g.__deadlineSweeperStarted = true;

  const parsed = Number(process.env.DEADLINE_SWEEP_INTERVAL_MS);
  const intervalMs = Number.isFinite(parsed) && parsed >= 500 ? parsed : DEFAULT_INTERVAL_MS;

  const run = async () => {
    try {
      await sweepOverdueCases();
    } catch (err) {
      console.error('deadline sweep failed:', (err as Error).message);
    }
  };

  setTimeout(run, Math.min(1000, intervalMs)).unref();
  setInterval(run, intervalMs).unref();
}
