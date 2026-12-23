import { sweepOverdueCases } from '@/lib/deadlines';

const DEFAULT_INTERVAL_MS = 60_000;
const g = globalThis as unknown as { __deadlineSweeperStarted?: boolean };

/** Starts the background overdue-deadline sweeper inside the Node server runtime (T3, D48). */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (!process.env.DATABASE_URL) return;
  if (g.__deadlineSweeperStarted) return;
  g.__deadlineSweeperStarted = true;

  if (!process.env.JWT_SECRET?.trim()) {
    console.warn('SECURITY WARNING: JWT_SECRET is empty; sessions will use an ephemeral key (set a 32+ char secret in production).');
  }
  if (process.env.COOKIE_SECURE !== 'true') {
    console.warn('SECURITY WARNING: COOKIE_SECURE is not true; cookies are not restricted to HTTPS.');
  }
  if (process.env.CITIZEN_DEMO_CODE === 'true') {
    console.warn('SECURITY WARNING: CITIZEN_DEMO_CODE=true; demo OTP codes are displayed on screen.');
  }

  const parsed = Number(process.env.DEADLINE_SWEEP_INTERVAL_MS);
  const intervalMs = Number.isFinite(parsed) && parsed >= 500 ? parsed : DEFAULT_INTERVAL_MS;

  let isRunning = false;
  const run = async () => {
    if (isRunning) return;
    isRunning = true;
    try {
      await sweepOverdueCases();
    } catch (err) {
      console.error('deadline sweep failed:', (err as Error).message);
    } finally {
      isRunning = false;
    }
  };

  setTimeout(run, Math.min(1000, intervalMs)).unref();
  setInterval(run, intervalMs).unref();
}
