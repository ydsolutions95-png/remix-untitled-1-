import { OperationType } from '../../lib/firebase';
import { getActiveRepository } from '../../repositories';
import { JournalEntry } from '../../types/accounting';
import { calculateJournalBalance, generateId } from '../../utils/format';
import {
  assertNonNegativeDecimal,
  assertPositiveDecimal,
  assertUniqueField,
  CURRENT_SCHEMA_VERSION,
  getActiveBranchId,
  getActiveOrgId,
  getActorInfo,
  recordAuditLog,
  rethrowServiceError,
  stripUndefined,
} from './tenant';

export async function saveJournalEntry(entry: JournalEntry, postNow: boolean) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  const cleanEntryCurrency = (entry.currencyCode || 'YER').trim().toUpperCase();
  const cleanRate = assertPositiveDecimal(entry.exchangeRate || 1, 'سعر صرف القيد', 4);
  const cleanLines = entry.lines.map((l) => ({
    ...l,
    currencyCode: (l.currencyCode || cleanEntryCurrency).trim().toUpperCase(),
    debit: assertNonNegativeDecimal(l.debit, 'المدين', 2),
    credit: assertNonNegativeDecimal(l.credit, 'الدائن', 2),
    exchangeRate: assertPositiveDecimal(l.exchangeRate || cleanRate, 'سعر صرف السطر', 4),
  }));

  const balance = calculateJournalBalance(cleanLines, cleanRate);
  if (postNow && !balance.isBalanced) {
    throw new Error(`لا يمكن ترحيل قيد غير متوازن (الفرق: ${balance.diff}).`);
  }

  try {
    const existing = (await repo.getById<Record<string, unknown>>('journal_entries', entry.id)) || {};
    if (existing.orgId && existing.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: القيد المحاسبي لا ينتمي للشركة النشطة.');
    }
    if (existing.status === 'posted' || existing.status === 'reversed') {
      throw new Error('لا يمكن تعديل قيد مرحّل مباشرة. استخدم العكس المحاسبي.');
    }
    await assertUniqueField('journal_entries', tenantOrgId, 'entryNo', entry.entryNo, entry.id, 'رقم القيد');

    await repo.upsert(
      'journal_entries',
      entry.id,
      stripUndefined({
        ...entry,
        exchangeRate: cleanRate,
        lines: cleanLines,
        isPosted: postNow,
        status: postNow ? 'posted' : 'draft',
        orgId: tenantOrgId,
        branchId: (existing.branchId as string | undefined) || entry.branchId || branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: (existing.createdBy as string | undefined) || actor.uid,
        createdAt: existing.createdAt || repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: postNow ? 'POST_JOURNAL' : 'SAVE_JOURNAL',
      entityType: 'journal_entries',
      entityId: entry.id,
      summary: `${postNow ? 'ترحيل' : 'حفظ'} قيد رقم ${entry.entryNo}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `journal_entries/${entry.id}`);
  }
}

export async function reverseJournalEntry(entry: JournalEntry) {
  const actor = getActorInfo();
  const tenantOrgId = entry.orgId || getActiveOrgId();
  const branchId = entry.branchId || getActiveBranchId();
  if (entry.status !== 'posted') {
    throw new Error('يمكن عكس القيود المرحلة فقط.');
  }
  const repo = getActiveRepository();
  const uow = repo.createUnitOfWork();
  const revId = generateId('je');
  const revLines = entry.lines.map((l) => ({
    ...l,
    id: generateId('jl'),
    debit: l.credit,
    credit: l.debit,
    description: `عكس: ${l.description}`,
  }));

  uow.set(
    'journal_entries',
    revId,
    stripUndefined({
      id: revId,
      entryNo: `REV-${entry.entryNo}`,
      date: new Date().toISOString().slice(0, 10),
      type: 'adjustment',
      currencyCode: entry.currencyCode,
      exchangeRate: entry.exchangeRate,
      reference: entry.entryNo,
      sourceType: entry.sourceType || 'manual',
      sourceId: entry.id,
      description: `قيد عكسي للقيد ${entry.entryNo}: ${entry.description}`,
      isPosted: true,
      status: 'posted',
      lines: revLines,
      orgId: tenantOrgId,
      branchId: branchId || undefined,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdBy: actor.uid,
      createdAt: repo.serverNow(),
      updatedAt: repo.serverNow(),
    })
  );

  uow.update('journal_entries', entry.id, {
    status: 'reversed',
    isPosted: false,
    updatedAt: repo.serverNow(),
  });

  try {
    await uow.commit();
    await recordAuditLog({
      action: 'REVERSE_JOURNAL',
      entityType: 'journal_entries',
      entityId: entry.id,
      summary: `عكس القيد المرحّل ${entry.entryNo} بقيد عكسي REV-${entry.entryNo}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `journal_entries/${entry.id}`);
  }
}
