import { OperationType } from '../../lib/firebase';
import { getActiveRepository } from '../../repositories';
import {
  JournalEntry,
  RecurringFrequency,
  RecurringTemplate,
  Voucher,
} from '../../types/accounting';
import { generateId, generateUniqueDocCode, roundMoney } from '../../utils/format';
import { saveJournalEntry } from './journalService';
import {
  assertNonNegativeDecimal,
  assertPositiveDecimal,
  CURRENT_SCHEMA_VERSION,
  getActiveBranchId,
  getActiveOrgId,
  getActorInfo,
  recordAuditLog,
  rethrowServiceError,
  stripUndefined,
} from './tenant';
import { saveVoucherBatch } from './voucherService';

export function computeNextRecurringDate(
  fromDateIso: string,
  frequency: RecurringFrequency,
  intervalDays = 30
): string {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(fromDateIso)
    ? new Date(`${fromDateIso}T00:00:00Z`)
    : new Date();
  if (Number.isNaN(base.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  const d = new Date(base.getTime());
  if (frequency === 'weekly') {
    d.setUTCDate(d.getUTCDate() + 7);
  } else if (frequency === 'monthly') {
    d.setUTCMonth(d.getUTCMonth() + 1);
  } else if (frequency === 'quarterly') {
    d.setUTCMonth(d.getUTCMonth() + 3);
  } else {
    const safeDays = Math.max(1, Math.min(365, Math.round(Number(intervalDays) || 30)));
    d.setUTCDate(d.getUTCDate() + safeDays);
  }
  return d.toISOString().slice(0, 10);
}

export async function saveRecurringTemplate(
  template: Omit<RecurringTemplate, 'id' | 'orgId' | 'createdBy'> & { id?: string; orgId?: string },
  isNew: boolean
): Promise<RecurringTemplate> {
  const actor = getActorInfo();
  const tenantOrgId = template.orgId || getActiveOrgId();
  const branchId = template.branchId || getActiveBranchId();
  const repo = getActiveRepository();
  const id = template.id || generateId('rec');

  if (!template.title || !template.title.trim()) {
    throw new Error('يرجى إدخال عنوان القيد أو السند الدوري.');
  }
  if (template.targetType === 'journal') {
    if (!template.journalPayload || template.journalPayload.lines.length < 2) {
      throw new Error('يجب أن يحتوي القيد الدوري على سطرين محاسبيين على الأقل.');
    }
  } else if (template.targetType === 'voucher') {
    if (!template.voucherPayload || template.voucherPayload.items.length === 0) {
      throw new Error('يجب أن يحتوي السند الدوري على سطر واحد على الأقل.');
    }
  }

  try {
    const existing = (await repo.getById<Record<string, unknown>>('recurring_templates', id)) || {};
    if (existing.orgId && existing.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: القالب الدوري لا ينتمي للشركة النشطة.');
    }

    const cleanDoc: RecurringTemplate = {
      ...template,
      id,
      title: template.title.trim(),
      runCount: Number(template.runCount ?? existing.runCount ?? 0) || 0,
      isActive: template.isActive !== false,
      autoPost: Boolean(template.autoPost),
      orgId: tenantOrgId,
      branchId: (existing.branchId as string | undefined) || branchId || undefined,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdBy: (existing.createdBy as string | undefined) || actor.uid,
    };

    await repo.upsert(
      'recurring_templates',
      id,
      stripUndefined({
        ...cleanDoc,
        createdAt: existing.createdAt || repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: isNew ? 'CREATE_RECURRING_TEMPLATE' : 'UPDATE_RECURRING_TEMPLATE',
      entityType: 'recurring_templates',
      entityId: id,
      summary: `${isNew ? 'إنشاء' : 'تحديث'} قالب دوري (${cleanDoc.targetType === 'journal' ? 'قيد' : 'سند'}): ${cleanDoc.title}`,
      orgId: tenantOrgId,
    });
    return cleanDoc;
  } catch (err) {
    rethrowServiceError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `recurring_templates/${id}`);
  }
}

export async function deleteRecurringTemplate(templateId: string, label: string, reason = 'حذف قالب دوري') {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  try {
    await repo.softDelete('recurring_templates', templateId, actor.uid, reason);
    await recordAuditLog({
      action: 'DELETE_RECURRING_TEMPLATE',
      entityType: 'recurring_templates',
      entityId: templateId,
      summary: `حذف القالب الدوري: ${label}`,
      reason,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.DELETE, `recurring_templates/${templateId}`);
  }
}

export async function executeRecurringTemplate(
  templateOrId: RecurringTemplate | string,
  options?: { runDate?: string; postNow?: boolean }
): Promise<{ generatedNo: string; nextRunDate: string }> {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  const id = typeof templateOrId === 'string' ? templateOrId : templateOrId.id;
  const fresh = await repo.getById<RecurringTemplate>('recurring_templates', id);
  const template = fresh || (typeof templateOrId === 'string' ? null : templateOrId);
  if (!template || template.deletedAt) {
    throw new Error('القالب الدوري غير موجود.');
  }
  if (!template.isActive) {
    throw new Error('القالب الدوري موقوف حالياً. فعّله قبل التنفيذ.');
  }

  const runDate = options?.runDate || template.nextRunDate || new Date().toISOString().slice(0, 10);
  const postNow = options?.postNow ?? template.autoPost;
  const tenantOrgId = template.orgId || getActiveOrgId();
  const branchId = template.branchId || getActiveBranchId();
  let generatedNo = '';

  if (template.targetType === 'journal' && template.journalPayload) {
    const p = template.journalPayload;
    generatedNo = generateUniqueDocCode('RJ');
    const je: JournalEntry = {
      id: generateId('je'),
      entryNo: generatedNo,
      date: runDate,
      type: p.type || 'daily',
      currencyCode: p.currencyCode || 'YER',
      exchangeRate: assertPositiveDecimal(p.exchangeRate || 1, 'سعر الصرف', 4),
      reference: p.reference || template.title,
      sourceType: 'manual',
      sourceId: template.id,
      description: `${p.description || template.title} (توليد دوري)`,
      isPosted: false,
      status: 'draft',
      lines: p.lines.map((l) => ({
        ...l,
        id: generateId('jl'),
        debit: assertNonNegativeDecimal(l.debit, 'المدين', 2),
        credit: assertNonNegativeDecimal(l.credit, 'الدائن', 2),
      })),
      orgId: tenantOrgId,
      branchId: branchId || undefined,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdBy: actor.uid,
    };
    await saveJournalEntry(je, postNow);
  } else if (template.targetType === 'voucher' && template.voucherPayload) {
    const p = template.voucherPayload;
    generatedNo = generateUniqueDocCode(p.type === 'receipt' ? 'RVR' : 'RVP');
    const batchId = generateId('vb');
    const rate = assertPositiveDecimal(p.exchangeRate || 1, 'سعر الصرف', 4);
    const vouchers: Voucher[] = p.items.map((item, idx) => ({
      id: generateId('v'),
      voucherNo: p.items.length === 1 ? generatedNo : `${generatedNo}-${idx + 1}`,
      batchId,
      type: p.type,
      partyType: item.partyType,
      date: runDate,
      partyId: item.partyId,
      partyName: item.partyName,
      amount: roundMoney(assertPositiveDecimal(item.amount, 'المبلغ', 2)),
      currencyCode: p.currencyCode || 'YER',
      exchangeRate: rate,
      cashboxId: p.cashboxId,
      notes: `${item.notes || template.title} (توليد دوري)`,
      invoiceRef: p.invoiceRef || '',
      status: 'draft',
      isPosted: false,
      orgId: tenantOrgId,
      branchId: branchId || undefined,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdBy: actor.uid,
    }));
    await saveVoucherBatch(vouchers, postNow);
  } else {
    throw new Error('بيانات القالب الدوري غير مكتملة.');
  }

  const nextRunDate = computeNextRecurringDate(runDate, template.frequency, template.intervalDays);
  const reachedEnd = Boolean(template.endDate && nextRunDate > template.endDate);

  try {
    await repo.updateFields('recurring_templates', template.id, {
      lastRunAt: new Date().toISOString(),
      nextRunDate,
      runCount: (Number(template.runCount) || 0) + 1,
      isActive: reachedEnd ? false : template.isActive,
      updatedAt: repo.serverNow(),
    });
    await recordAuditLog({
      action: 'EXECUTE_RECURRING_TEMPLATE',
      entityType: 'recurring_templates',
      entityId: template.id,
      summary: `تنفيذ القالب الدوري "${template.title}" وتوليد ${generatedNo} (${postNow ? 'مرحّل' : 'مسودة'})`,
      orgId: tenantOrgId,
    });
    return { generatedNo, nextRunDate };
  } catch (err) {
    rethrowServiceError(err, OperationType.UPDATE, `recurring_templates/${template.id}`);
  }
}
