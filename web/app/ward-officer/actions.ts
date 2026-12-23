'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { clientAddress, requireRole } from '@/lib/auth/staff';
import { getI18n } from '@/lib/i18n';
import { overrideCasePriority, type PriorityFormState } from '@/lib/priority';
import { askWardQuestion, QA_PRESETS, runQaPreset, type QaPreset, type QaResult } from '@/lib/qa';
import { handleRuleFormAction, type RuleFormState } from '@/lib/rules';
import {
  acceptWardCompletion,
  approveWardCase,
  closeFlaggedCase,
  rejectWardCase,
  returnFlaggedCaseToRouting,
  returnWardCaseToField,
  returnWardCompletionToField,
  summarizeWardCase,
  type WardActionError,
  type WardSummaryAiStatus,
} from '@/lib/ward';

export type WardFormState = {
  error?: WardActionError;
};

export type WardSummaryFormState = {
  error?: 'caseInvalid';
  aiRan?: boolean;
  aiStatus?: WardSummaryAiStatus;
  aiSummary?: string | null;
  aiContradictions?: string[];
  aiOrderDraft?: string | null;
  aiModel?: string | null;
};

const text = (form: FormData, name: string) => String(form.get(name) ?? '').trim();

export async function approve(_: WardFormState, form: FormData): Promise<WardFormState> {
  const staff = await requireRole('ward_officer');
  const caseId = text(form, 'id');
  const res = await approveWardCase(
    staff,
    caseId,
    { reason: text(form, 'reason'), orderText: text(form, 'orderText') },
    await clientAddress(),
  );
  if (!res.ok) return { error: res.error };

  revalidatePath('/ward-officer');
  revalidatePath(`/ward-officer/${caseId}`);
  revalidatePath('/field-officer');
  redirect(`/ward-officer?approved=${res.trackingNumber}`);
}

export async function returnToField(_: WardFormState, form: FormData): Promise<WardFormState> {
  const staff = await requireRole('ward_officer');
  const caseId = text(form, 'id');
  const res = await returnWardCaseToField(staff, caseId, text(form, 'reason'), await clientAddress());
  if (!res.ok) return { error: res.error };

  revalidatePath('/ward-officer');
  revalidatePath(`/ward-officer/${caseId}`);
  revalidatePath('/field-officer');
  revalidatePath(`/field-officer/${caseId}`);
  redirect(`/ward-officer?returned=${res.trackingNumber}`);
}

export async function reject(_: WardFormState, form: FormData): Promise<WardFormState> {
  const staff = await requireRole('ward_officer');
  const caseId = text(form, 'id');
  const res = await rejectWardCase(
    staff,
    caseId,
    { reason: text(form, 'reason'), orderText: text(form, 'orderText') },
    await clientAddress(),
  );
  if (!res.ok) return { error: res.error };

  revalidatePath('/ward-officer');
  revalidatePath(`/ward-officer/${caseId}`);
  redirect(`/ward-officer?rejected=${res.trackingNumber}`);
}

export async function closeFlagged(_: WardFormState, form: FormData): Promise<WardFormState> {
  const staff = await requireRole('ward_officer');
  const caseId = text(form, 'id');
  const res = await closeFlaggedCase(
    staff,
    caseId,
    {
      reason: text(form, 'reason'),
      orderText: text(form, 'orderText'),
      duplicateOf: text(form, 'duplicateOf'),
    },
    await clientAddress(),
  );
  if (!res.ok) return { error: res.error };

  revalidatePath('/ward-officer');
  revalidatePath(`/ward-officer/${caseId}`);
  revalidatePath('/complaint-officer');
  redirect(`/ward-officer?tab=flagged&closed=${res.trackingNumber}`);
}

export async function returnFlagged(_: WardFormState, form: FormData): Promise<WardFormState> {
  const staff = await requireRole('ward_officer');
  const caseId = text(form, 'id');
  const res = await returnFlaggedCaseToRouting(staff, caseId, text(form, 'reason'), await clientAddress());
  if (!res.ok) return { error: res.error };

  revalidatePath('/ward-officer');
  revalidatePath(`/ward-officer/${caseId}`);
  revalidatePath('/complaint-officer');
  redirect(`/ward-officer?tab=flagged&routed=${res.trackingNumber}`);
}

export async function overridePriority(_: PriorityFormState, form: FormData): Promise<PriorityFormState> {
  const staff = await requireRole('ward_officer');
  const caseId = text(form, 'id');
  const ok = await overrideCasePriority(
    staff,
    caseId,
    text(form, 'priority'),
    text(form, 'priorityReason'),
    await clientAddress(),
  );
  revalidatePath('/ward-officer');
  revalidatePath(`/ward-officer/${caseId}`);
  revalidatePath('/field-officer');
  revalidatePath('/complaint-officer');
  return ok ? { saved: true } : { error: 'caseInvalid' };
}

export async function manageRule(_: RuleFormState, form: FormData): Promise<RuleFormState> {
  const staff = await requireRole('ward_officer');
  const caseId = text(form, 'id');
  const res = await handleRuleFormAction(staff, form, await clientAddress());
  revalidatePath('/ward-officer');
  revalidatePath(`/ward-officer/${caseId}`);
  revalidatePath('/field-officer');
  revalidatePath(`/field-officer/${caseId}`);
  revalidatePath('/complaint-officer');
  return res;
}

export async function refreshAiSummary(_: WardSummaryFormState, form: FormData): Promise<WardSummaryFormState> {
  const staff = await requireRole('ward_officer');
  const caseId = text(form, 'id');
  const { lang } = await getI18n();
  const res = await summarizeWardCase(
    caseId,
    lang,
    staff.wards.map((w) => w.code),
  );
  if (!res.ok) return { error: res.error };

  revalidatePath('/ward-officer');
  revalidatePath(`/ward-officer/${caseId}`);
  return {
    aiRan: true,
    aiStatus: res.aiStatus,
    aiSummary: res.aiSummary,
    aiContradictions: res.aiContradictions,
    aiOrderDraft: res.aiOrderDraft,
    aiModel: res.aiModel,
  };
}

export async function acceptCompletion(_: WardFormState, form: FormData): Promise<WardFormState> {
  const staff = await requireRole('ward_officer');
  const caseId = text(form, 'id');
  const res = await acceptWardCompletion(staff, caseId, text(form, 'reason'), await clientAddress());
  if (!res.ok) return { error: res.error };

  revalidatePath('/ward-officer');
  revalidatePath(`/ward-officer/${caseId}`);
  revalidatePath('/field-officer');
  revalidatePath(`/field-officer/${caseId}`);
  revalidatePath('/complaint-officer');
  redirect(`/ward-officer?tab=completions&accepted=${res.trackingNumber}`);
}

export async function returnCompletion(_: WardFormState, form: FormData): Promise<WardFormState> {
  const staff = await requireRole('ward_officer');
  const caseId = text(form, 'id');
  const res = await returnWardCompletionToField(staff, caseId, text(form, 'reason'), await clientAddress());
  if (!res.ok) return { error: res.error };

  revalidatePath('/ward-officer');
  revalidatePath(`/ward-officer/${caseId}`);
  revalidatePath('/field-officer');
  revalidatePath(`/field-officer/${caseId}`);
  redirect(`/ward-officer?tab=completions&compReturned=${res.trackingNumber}`);
}

export type QaFormState = {
  result?: QaResult;
};

export async function askQuestion(_: QaFormState, form: FormData): Promise<QaFormState> {
  const staff = await requireRole('ward_officer');
  const { lang } = await getI18n();
  const address = await clientAddress();
  const presetRaw = text(form, 'preset');
  if (presetRaw && (QA_PRESETS as readonly string[]).includes(presetRaw)) {
    const result = await runQaPreset(staff, presetRaw as QaPreset, lang, address);
    return { result };
  }
  const result = await askWardQuestion(staff, text(form, 'question'), lang, address);
  return { result };
}
