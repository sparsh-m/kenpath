'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { toPhone } from '@/lib/auth/citizen';
import { clientAddress, requireRole } from '@/lib/auth/staff';
import * as cases from '@/lib/cases';
import { fileComplaint, MAX_PHOTOS, processComplaintIntake, toPhoto, wardAt } from '@/lib/complaints';
import { overrideCasePriority, type PriorityFormState } from '@/lib/priority';
import { handleRuleFormAction, matchComplaintRules, type RuleFormState } from '@/lib/rules';

export type CaseState = { error?: 'caseInvalid' | 'reasonNeeded' };

const text = (form: FormData, name: string) => String(form.get(name) ?? '').trim();

async function done(ok: boolean): Promise<CaseState> {
  revalidatePath('/complaint-officer');
  return ok ? {} : { error: 'caseInvalid' };
}

export async function assign(_: CaseState, form: FormData): Promise<CaseState> {
  const staff = await requireRole('complaint_officer');
  const caseId = text(form, 'id');
  const assignment = {
    type: text(form, 'type'),
    department: text(form, 'department'),
    severity: text(form, 'severity'),
    officerId: text(form, 'officer'),
    deadlineUrgent: form.get('deadlineUrgent') === '1' || form.get('deadlineUrgent') === 'on',
  };
  const res = await cases.assignCase(staff, caseId, assignment, await clientAddress());
  if (res.ok && res.typeChanged) {
    after(() => matchComplaintRules(caseId));
  }
  return done(res.ok);
}

export async function manageRule(_: RuleFormState, form: FormData): Promise<RuleFormState> {
  const staff = await requireRole('complaint_officer');
  const caseId = text(form, 'id');
  const res = await handleRuleFormAction(staff, form, await clientAddress());
  revalidatePath('/complaint-officer');
  revalidatePath(`/field-officer/${caseId}`);
  revalidatePath(`/ward-officer/${caseId}`);
  return res;
}

export async function overridePriority(_: PriorityFormState, form: FormData): Promise<PriorityFormState> {
  const staff = await requireRole('complaint_officer');
  const ok = await overrideCasePriority(
    staff,
    text(form, 'id'),
    text(form, 'priority'),
    text(form, 'priorityReason'),
    await clientAddress(),
  );
  revalidatePath('/complaint-officer');
  revalidatePath('/field-officer');
  revalidatePath('/ward-officer');
  return ok ? { saved: true } : { error: 'caseInvalid' };
}

export async function hold(_: CaseState, form: FormData): Promise<CaseState> {
  const staff = await requireRole('complaint_officer');
  const reason = text(form, 'reason').slice(0, 500);
  if (!reason) return { error: 'reasonNeeded' };
  return done(await cases.holdCase(staff, text(form, 'id'), reason, await clientAddress()));
}

export async function resume(_: CaseState, form: FormData): Promise<CaseState> {
  const staff = await requireRole('complaint_officer');
  return done(await cases.resumeCase(staff, text(form, 'id'), await clientAddress()));
}

export async function flag(_: CaseState, form: FormData): Promise<CaseState> {
  const staff = await requireRole('complaint_officer');
  const note = text(form, 'note').slice(0, 500);
  if (!note) return { error: 'reasonNeeded' };
  return done(await cases.flagCase(staff, text(form, 'id'), text(form, 'reason'), note, await clientAddress()));
}

export async function referEmergency(_: CaseState, form: FormData): Promise<CaseState> {
  const staff = await requireRole('complaint_officer');
  const note = text(form, 'emergencyNote').slice(0, 500);
  if (!note) return { error: 'reasonNeeded' };
  return done(await cases.referEmergency(staff, text(form, 'id'), text(form, 'service'), note, await clientAddress()));
}

export type RegisterState = { error?: 'needDescription' | 'needLocation' | 'notYourWard' | 'badPhone' | 'needPhoto' };

/** A complaint from someone at the counter or on the phone. A photo is not required. */
export async function register(_: RegisterState, form: FormData): Promise<RegisterState> {
  const staff = await requireRole('complaint_officer');
  const description = text(form, 'description').slice(0, 1000);
  if (!description) return { error: 'needDescription' };
  const phone = text(form, 'phone');
  if (phone && !toPhone(phone)) return { error: 'badPhone' };
  const lng = Number(form.get('lng') || NaN);
  const lat = Number(form.get('lat') || NaN);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return { error: 'needLocation' };
  const ward = await wardAt(lng, lat);
  if (!ward || !staff.wards.some((w) => w.code === ward)) return { error: 'notYourWard' };

  const files = form.getAll('photos').filter((f): f is File => f instanceof File && f.size > 0);
  const photos = await Promise.all(files.map(async (f) => toPhoto(Buffer.from(await f.arrayBuffer()))));
  if (files.length > MAX_PHOTOS || photos.some((p) => !p)) return { error: 'needPhoto' };

  const filed = await fileComplaint({
    by: {
      officer: staff,
      source: form.get('source') === 'phone' ? 'phone' : 'walk_in',
      callerName: text(form, 'name').slice(0, 100) || null,
      callerPhone: phone ? toPhone(phone) : null,
    },
    description,
    lng,
    lat,
    accuracy: null,
    ward,
    photos: photos.map((p) => p!),
    address: await clientAddress(),
  });
  after(() => processComplaintIntake(filed!.id));
  redirect(`/complaint-officer?registered=${filed!.trackingNumber}`);
}
