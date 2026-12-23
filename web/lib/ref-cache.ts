// In-process TTL cache for immutable/rarely-changing reference tables (D102).
import { db } from '@/lib/db';
import { listCatalogueRules, type CatalogueRuleOption } from '@/lib/rules';

const TTL_MS = 5 * 60 * 1000;

export type RefComplaintType = {
  code: string;
  name: string;
  department: string;
  deadline_hours: number;
};

export type RefDepartment = {
  code: string;
  name: string;
  outside_agency: boolean;
};

export type RefWard = {
  code: string;
  name: string;
};

type CacheEntry<T> = {
  expiresAt: number;
  promise: Promise<T>;
};

const globalCache = globalThis as unknown as {
  __wardpravahRefCache?: Map<string, CacheEntry<unknown>>;
};

const store = (globalCache.__wardpravahRefCache ??= new Map<string, CacheEntry<unknown>>());

function cached<T>(key: string, loader: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = store.get(key) as CacheEntry<T> | undefined;
  if (hit && hit.expiresAt > now) {
    return hit.promise;
  }
  const promise = loader().catch((err) => {
    if (store.get(key)?.promise === promise) {
      store.delete(key);
    }
    throw err;
  });
  store.set(key, { expiresAt: now + TTL_MS, promise });
  return promise;
}

export function getComplaintTypes(): Promise<RefComplaintType[]> {
  return cached('complaint_types', async () => [
    ...(await db()<RefComplaintType[]>`
      SELECT code, name, department, deadline_hours FROM complaint_types ORDER BY code`),
  ]);
}

export function getDepartments(): Promise<RefDepartment[]> {
  return cached('departments', async () => [
    ...(await db()<RefDepartment[]>`
      SELECT code, name, outside_agency FROM departments ORDER BY code`),
  ]);
}

export function getWards(): Promise<RefWard[]> {
  return cached('wards', async () => [
    ...(await db()<RefWard[]>`SELECT code, name FROM wards`),
  ]);
}

export function getCachedCatalogueRules(): Promise<CatalogueRuleOption[]> {
  return cached('catalogue_rules', () => listCatalogueRules());
}
