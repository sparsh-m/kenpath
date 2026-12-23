'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { clientAddress, requireRole } from '@/lib/auth/staff';
import { runInBg } from '@/lib/bg';
import { completeCase, type CompletionError } from '@/lib/completions';
import { getI18n } from '@/lib/i18n';
import {
  deleteDraftPhoto,
  type InspectionAiStatus,
  returnCase,
  runInspectionDraft,
  saveOrSubmitInspection,
} from '@/lib/inspections';
import { parseCaptureMeta } from '@/lib/photo-checks';
import { parsePhotoUploads } from '@/lib/photos';
import { overrideCasePriority, type PriorityFormState } from '@/lib/priority';
import { handleRuleFormAction, type RuleFormState } from '@/lib/rules';
import { summarizeWardCase } from '@/lib/ward';

export type InspectionFormState = {
  error?: 'caseInvalid' | 'needPhoto' | 'needInspectionPhoto' | 'needReport' | 'tooManyPhotos' | 'invalidCost';
  saved?: boolean;
  aiRan?: boolean;
  aiStatus?: InspectionAiStatus;
  aiGaps?: string[];
  aiDraft?: string | null;
  aiModel?: string | null;
};

export type ReturnFormState = {
  error?: 'caseInvalid' | 'reasonNeeded';
};

export type CompletionFormState = {
  error?: CompletionError | 'needPhoto';
};

const text = (form: FormData, name: string) => String(form.get(name) ?? '').trim();

export async function inspect(_: InspectionFormState, form: FormData): Promise<InspectionFormState> {
  const staff = await requireRole('field_officer');
  const caseId = text(form, 'id');
  const intent = text(form, 'intent');
  const submit = intent === 'submit';

  const photos = await parsePhotoUploads(form, 'photos');
  if (!photos) return { error: 'needPhoto' };
  const captureMeta = parseCaptureMeta(form, photos.length);

  const count = Math.max(0, Math.min(20, Number(form.get('checklistCount') || 0)));
  const checks: boolean[] = [];
  const notes: string[] = [];
  for (let i = 0; i < count; i++) {
    checks.push(form.get(`check_${i}`) === 'on' || form.get(`check_${i}`) === '1');
    notes.push(text(form, `note_${i}`));
  }

  const rawCost = text(form, 'estimatedCost');
  let estimatedCost: number | null = null;
  if (rawCost !== '') {
    const parsed = Number(rawCost);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 9999999999.99) return { error: 'invalidCost' };
    estimatedCost = Math.round(parsed * 100) / 100;
  }

  const res = await saveOrSubmitInspection({
    actor: staff,
    caseId,
    input: {
      checks,
      notes,
      remarks: text(form, 'remarks'),
      severity: text(form, 'severity'),
      estimatedCost,
      supplierRef: text(form, 'supplierRef') || null,
      report: text(form, 'report'),
    },
    photos,
    captureMeta,
    submit,
    address: await clientAddress(),
  });

  if (!res.ok) return { error: res.error };

  if (intent === 'ai_draft') {
    const aiRes = await runInspectionDraft(staff, caseId);
    revalidatePath('/field-officer');
    revalidatePath(`/field-officer/${caseId}`);
    if (!aiRes.ok) return { error: aiRes.error };
    return {
      saved: true,
      aiRan: true,
      aiStatus: aiRes.aiStatus,
      aiGaps: aiRes.aiGaps,
      aiDraft: aiRes.aiDraft,
      aiModel: aiRes.aiModel,
    };
  }

  revalidatePath('/field-officer');
  revalidatePath(`/field-officer/${caseId}`);
  if (submit) {
    after(() => runInBg(() => summarizeWardCase(caseId, 'mr')));
    revalidatePath('/complaint-officer');
    revalidatePath('/ward-officer');
    revalidatePath(`/ward-officer/${caseId}`);
    redirect(`/field-officer?submitted=${res.trackingNumber}`);
  }
  return { saved: true };
}

export async function removePhoto(form: FormData) {
  const staff = await requireRole('field_officer');
  const caseId = text(form, 'caseId');
  const photoId = text(form, 'photoId');
  await deleteDraftPhoto(staff, caseId, photoId);
  revalidatePath(`/field-officer/${caseId}`);
  revalidatePath('/field-officer');
}

export async function returnToRouting(_: ReturnFormState, form: FormData): Promise<ReturnFormState> {
  const staff = await requireRole('field_officer');
  const caseId = text(form, 'id');
  const reason = text(form, 'reason').slice(0, 500);
  if (!reason) return { error: 'reasonNeeded' };

  const res = await returnCase(staff, caseId, reason, await clientAddress());
  if (!res.ok) return { error: res.error };

  revalidatePath('/field-officer');
  revalidatePath('/complaint-officer');
  redirect(`/field-officer?returned=${res.trackingNumber}`);
}

export async function complete(_: CompletionFormState, form: FormData): Promise<CompletionFormState> {
  const staff = await requireRole('field_officer');
  const caseId = text(form, 'id');
  const photos = await parsePhotoUploads(form, 'photos');
  if (!photos) return { error: 'needPhoto' };
  if (photos.length < 1) return { error: 'needCompletionPhoto' };
  const captureMeta = parseCaptureMeta(form, photos.length);
  const { lang } = await getI18n();

  const res = await completeCase({
    actor: staff,
    caseId,
    note: text(form, 'note'),
    photos,
    captureMeta,
    lang,
    address: await clientAddress(),
  });
  if (!res.ok) return { error: res.error };

  revalidatePath('/field-officer');
  revalidatePath(`/field-officer/${caseId}`);
  revalidatePath('/ward-officer');
  revalidatePath(`/ward-officer/${caseId}`);
  revalidatePath('/complaint-officer');
  if (res.heldForReview) {
    redirect(`/field-officer?tab=submitted&held=${res.trackingNumber}`);
  }
  redirect(`/field-officer?tab=approved&closed=${res.trackingNumber}`);
}

export async function overridePriority(_: PriorityFormState, form: FormData): Promise<PriorityFormState> {
  const staff = await requireRole('field_officer');
  const caseId = text(form, 'id');
  const ok = await overrideCasePriority(
    staff,
    caseId,
    text(form, 'priority'),
    text(form, 'priorityReason'),
    await clientAddress(),
  );
  revalidatePath('/field-officer');
  revalidatePath(`/field-officer/${caseId}`);
  revalidatePath('/ward-officer');
  revalidatePath('/complaint-officer');
  return ok ? { saved: true } : { error: 'caseInvalid' };
}

export async function manageRule(_: RuleFormState, form: FormData): Promise<RuleFormState> {
  const staff = await requireRole('field_officer');
  const caseId = text(form, 'id');
  const res = await handleRuleFormAction(staff, form, await clientAddress());
  revalidatePath('/field-officer');
  revalidatePath(`/field-officer/${caseId}`);
  revalidatePath('/ward-officer');
  revalidatePath(`/ward-officer/${caseId}`);
  revalidatePath('/complaint-officer');
  return res;
}
