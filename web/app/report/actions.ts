'use server';

import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { createCode, demoCodes, getCitizen, redeemCode, toPhone } from '@/lib/auth/citizen';
import { setSessionCookies } from '@/lib/auth/cookies';
import { createSession } from '@/lib/auth/session';
import { clientAddress } from '@/lib/auth/staff';
import { fileComplaint, MAX_PHOTOS, processComplaintIntake, toPhoto, wardAt } from '@/lib/complaints';
import { db } from '@/lib/db';

export type CodeState = {
  phone?: string;
  code?: string; // demonstration only: shown on screen
  error?: 'badPhone' | 'badCode' | 'codeWait' | 'tooMany' | 'codeOff';
};

/** Codes asked for and codes got wrong, counted per network address. */
async function addressLimited(address: string, limit = 20) {
  const sql = db();
  const [{ count }] = await sql<{ count: number }[]>`
    SELECT count(*)::int AS count FROM sign_in_failures
     WHERE address = ${'citizen:' + address} AND at > now() - interval '15 minutes'`;
  if (count >= limit) return true;
  await sql`INSERT INTO sign_in_failures (address) VALUES (${'citizen:' + address})`;
  return false;
}

export async function citizenSignIn(previous: CodeState, form: FormData): Promise<CodeState> {
  if (!demoCodes()) return { error: 'codeOff' };
  const phone = toPhone(String(form.get('phone') ?? ''));
  if (!phone) return { error: 'badPhone' };
  const address = await clientAddress();
  if (await addressLimited(address)) return { ...previous, error: 'tooMany' };

  if (!form.has('code')) {
    const code = await createCode(phone);
    return code ? { phone, code } : { error: 'codeWait' };
  }
  const userId = await redeemCode(phone, String(form.get('code')).trim());
  if (!userId) return { phone, code: previous.code, error: 'badCode' };
  await setSessionCookies(await createSession(userId, address));
  redirect('/report');
}

export type ReportState = { error?: 'needPhoto' | 'needLocation' | 'outside' | 'longText' | 'dailyLimit' };

export async function submitComplaint(_: ReportState, form: FormData): Promise<ReportState> {
  const citizen = await getCitizen();
  if (!citizen) redirect('/report');

  const description = String(form.get('description') ?? '').trim() || null;
  if (description && description.length > 1000) return { error: 'longText' };
  const lng = Number(form.get('lng') || NaN);
  const lat = Number(form.get('lat') || NaN);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return { error: 'needLocation' };
  const accuracy = Number(form.get('accuracy') || NaN);

  const files = form.getAll('photos').filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length < 1 || files.length > MAX_PHOTOS) return { error: 'needPhoto' };
  const photos = await Promise.all(files.map(async (f) => toPhoto(Buffer.from(await f.arrayBuffer()))));
  if (photos.some((p) => !p)) return { error: 'needPhoto' };

  const ward = await wardAt(lng, lat);
  if (!ward) return { error: 'outside' };

  const filed = await fileComplaint({
    by: { citizenId: citizen.id },
    description,
    lng,
    lat,
    accuracy: Number.isFinite(accuracy) ? Math.round(Math.min(accuracy, 100_000)) : null,
    ward,
    photos: photos.map((p) => p!),
    address: await clientAddress(),
  });
  if (!filed) return { error: 'dailyLimit' };
  // Runs after the reply is sent, so the citizen does not wait for the model.
  after(() => processComplaintIntake(filed.id));
  redirect(`/report/done?n=${filed.trackingNumber}`);
}
