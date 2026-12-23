'use server';

import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { createCode, demoCodes, getCitizen, redeemCode, toPhone } from '@/lib/auth/citizen';
import { setSessionCookies } from '@/lib/auth/cookies';
import { pruneExpiredSignInFailures } from '@/lib/auth/password';
import { createSession } from '@/lib/auth/session';
import { clientAddress } from '@/lib/auth/staff';
import { runInBg } from '@/lib/bg';
import { fileComplaint, MAX_PHOTOS, processComplaintIntake, wardAt } from '@/lib/complaints';
import { db } from '@/lib/db';
import { parsePhotoUploads } from '@/lib/photos';

export type CodeState = {
  phone?: string;
  code?: string; // demonstration only: shown on screen
  error?: 'badPhone' | 'badCode' | 'codeWait' | 'tooMany' | 'codeOff';
};

/** Checks failed citizen OTP attempts per network address (throttled pruning of expired entries). */
async function isCitizenAddressLimited(address: string, limit = 20) {
  const sql = db();
  pruneExpiredSignInFailures();
  const [{ count }] = await sql<{ count: number }[]>`
    SELECT count(*)::int AS count FROM sign_in_failures
     WHERE address = ${'citizen:' + address} AND at > now() - interval '15 minutes'`;
  return count >= limit;
}

async function recordCitizenFailure(address: string) {
  await db()`INSERT INTO sign_in_failures (address) VALUES (${'citizen:' + address})`;
}

export async function citizenSignIn(previous: CodeState, form: FormData): Promise<CodeState> {
  if (!demoCodes()) return { error: 'codeOff' };
  const phone = toPhone(String(form.get('phone') ?? ''));
  if (!phone) return { error: 'badPhone' };
  const address = await clientAddress();
  if (await isCitizenAddressLimited(address)) return { ...previous, error: 'tooMany' };

  if (!form.has('code')) {
    const code = await createCode(phone);
    return code
      ? { phone, code }
      : { phone, ...(previous.phone === phone && previous.code ? { code: previous.code } : {}), error: 'codeWait' };
  }
  const redeemed = await redeemCode(phone, String(form.get('code')).trim());
  if (!redeemed.ok) {
    await recordCitizenFailure(address);
    return { phone, ...(redeemed.dead ? {} : { code: previous.code }), error: 'badCode' };
  }
  await setSessionCookies(await createSession(redeemed.userId, address, 'citizen'));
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

  const photos = await parsePhotoUploads(form, 'photos', MAX_PHOTOS);
  if (!photos || photos.length < 1) return { error: 'needPhoto' };

  const ward = await wardAt(lng, lat);
  if (!ward) return { error: 'outside' };

  const filed = await fileComplaint({
    by: { citizenId: citizen.id },
    description,
    lng,
    lat,
    accuracy: Number.isFinite(accuracy) ? Math.round(Math.min(accuracy, 100_000)) : null,
    ward,
    photos,
    address: await clientAddress(),
  });
  if (!filed) return { error: 'dailyLimit' };
  // Runs after the reply is sent, so the citizen does not wait for the model.
  after(() => runInBg(() => processComplaintIntake(filed.id)));
  redirect(`/report/done?n=${filed.trackingNumber}`);
}
