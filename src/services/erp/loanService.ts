import { OperationType } from '../../lib/firebase';
import { getActiveRepository } from '../../repositories';
import { FarmerLoan, JournalEntry } from '../../types/accounting';
import {
  allocateLoanRepayment,
  generateId,
  generateUniqueDocCode,
  roundDecimal,
  roundMoney,
} from '../../utils/format';
import {
  assertForeignKey,
  assertPositiveDecimal,
  assertUniqueField,
  CURRENT_SCHEMA_VERSION,
  getActiveBranchId,
  getActiveOrgId,
  getActorInfo,
  recordAuditLog,
  resolveTenantAccount,
  rethrowServiceError,
  stripUndefined,
} from './tenant';

export async function createAndPostLoan(loan: FarmerLoan, postNow: boolean) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  const cleanAmount = assertPositiveDecimal(loan.amount, 'مبلغ القرض', 2);
  const cleanRate = assertPositiveDecimal(loan.exchangeRate || 1, 'سعر الصرف', 4);
  await assertUniqueField('loans', tenantOrgId, 'loanNo', loan.loanNo, loan.id, 'رقم القرض');
  if (loan.farmerId) {
    await assertForeignKey('farmers', loan.farmerId, tenantOrgId, 'المزارع');
  }
  if (loan.kind === 'cash' && loan.cashboxId) {
    await assertForeignKey('cashboxes', loan.cashboxId, tenantOrgId, 'الصندوق');
  }

  const uow = repo.createUnitOfWork();
  let jeId: string | undefined;

  if (postNow) {
    jeId = generateId('je');
    const [accLoans, accCash, accInv] = await Promise.all([
      resolveTenantAccount(tenantOrgId, '1104', 'acc_1104', 'قروض وسلف المزارعين'),
      resolveTenantAccount(tenantOrgId, '1101', 'acc_1101', 'الصناديق والنقدية'),
      resolveTenantAccount(tenantOrgId, '1105', 'acc_1105', 'مخزون الوكالة والمستلزمات'),
    ]);

    const creditAccount =
      loan.kind === 'cash'
        ? { id: accCash.id, code: accCash.code, name: accCash.name, partyType: 'cashbox' as const, partyId: loan.cashboxId }
        : { id: accInv.id, code: accInv.code, name: accInv.name, partyType: 'none' as const, partyId: undefined };

    uow.set(
      'journal_entries',
      jeId,
      stripUndefined({
        id: jeId,
        entryNo: `JV-${loan.loanNo}`,
        date: loan.date,
        type: 'daily',
        currencyCode: loan.currencyCode,
        exchangeRate: cleanRate,
        reference: loan.loanNo,
        sourceType: 'loan',
        sourceId: loan.id,
        description: `صرف قرض ${loan.kind === 'cash' ? 'نقدي' : 'عيني'} رقم ${loan.loanNo} للمزارع ${loan.farmerName}`,
        isPosted: true,
        status: 'posted',
        lines: [
          {
            id: generateId('jl'),
            accountId: accLoans.id,
            accountCode: accLoans.code,
            accountName: accLoans.name,
            partyType: 'supplier',
            partyId: loan.farmerId,
            partyName: loan.farmerName,
            currencyCode: loan.currencyCode,
            exchangeRate: cleanRate,
            debit: cleanAmount,
            credit: 0,
            description: loan.reason,
          },
          {
            id: generateId('jl'),
            accountId: creditAccount.id,
            accountCode: creditAccount.code,
            accountName: creditAccount.name,
            partyType: creditAccount.partyType,
            partyId: creditAccount.partyId,
            currencyCode: loan.currencyCode,
            exchangeRate: cleanRate,
            debit: 0,
            credit: cleanAmount,
            description: `صرف قرض ${loan.loanNo}`,
          },
        ],
        orgId: tenantOrgId,
        branchId: branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: actor.uid,
        createdAt: repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );

    if (loan.kind === 'in_kind' && loan.item && loan.qty) {
      const movId = generateId('mov');
      uow.set(
        'inventory_movements',
        movId,
        stripUndefined({
          id: movId,
          movementNo: `LN-OUT-${loan.loanNo}`,
          date: loan.date,
          type: 'issue',
          ownership: 'agency_owned',
          warehouse: loan.warehouse || 'المخزن الرئيسي - الوكالة',
          batchNo: loan.loanNo,
          item: loan.item,
          unit: loan.unit || 'سلة',
          qtyIn: 0,
          qtyOut: roundDecimal(loan.qty, 3),
          unitCost: roundMoney(loan.unitCost || 0),
          farmerId: loan.farmerId,
          farmerName: loan.farmerName,
          sourceType: 'loan',
          sourceId: loan.id,
          sourceRef: loan.loanNo,
          notes: `صرف قرض عيني للمزارع ${loan.farmerName}`,
          status: 'posted',
          orgId: tenantOrgId,
          branchId: branchId || undefined,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          createdBy: actor.uid,
          createdAt: repo.serverNow(),
          updatedAt: repo.serverNow(),
        })
      );
    }
  }

  uow.set(
    'loans',
    loan.id,
    stripUndefined({
      ...loan,
      amount: cleanAmount,
      exchangeRate: cleanRate,
      paidAmount: roundMoney(loan.paidAmount || 0),
      remainingAmount: roundMoney(loan.remainingAmount ?? cleanAmount),
      status: postNow ? 'posted' : 'draft',
      isPosted: postNow,
      journalEntryId: jeId,
      orgId: tenantOrgId,
      branchId: loan.branchId || branchId || undefined,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdBy: actor.uid,
      createdAt: repo.serverNow(),
      updatedAt: repo.serverNow(),
    })
  );

  try {
    await uow.commit();
    await recordAuditLog({
      action: postNow ? 'POST_LOAN' : 'CREATE_LOAN',
      entityType: 'loans',
      entityId: loan.id,
      summary: `${postNow ? 'ترحيل' : 'إنشاء'} قرض ${loan.loanNo} للمزارع ${loan.farmerName} بمبلغ ${cleanAmount}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `loans/${loan.id}`);
  }
}

export async function recordLoanRepayment(
  loan: FarmerLoan,
  amount: number,
  date: string,
  cashboxId: string,
  notes: string
) {
  const actor = getActorInfo();
  const tenantOrgId = loan.orgId || getActiveOrgId();
  const branchId = loan.branchId || getActiveBranchId();
  const repo = getActiveRepository();
  const cleanAmount = assertPositiveDecimal(amount, 'مبلغ السداد', 2);
  if (cleanAmount > loan.remainingAmount) {
    throw new Error('مبلغ السداد غير صحيح أو يتجاوز الرصيد المتبقي.');
  }
  await assertForeignKey('cashboxes', cashboxId, tenantOrgId, 'الصندوق');

  const [accCash, accLoans] = await Promise.all([
    resolveTenantAccount(tenantOrgId, '1101', 'acc_1101', 'الصناديق والنقدية'),
    resolveTenantAccount(tenantOrgId, '1104', 'acc_1104', 'قروض وسلف المزارعين'),
  ]);

  const uow = repo.createUnitOfWork();
  const newPaid = roundMoney(loan.paidAmount + cleanAmount);
  const newRemaining = roundMoney(loan.amount - newPaid);

  const { updatedInstallments } = allocateLoanRepayment(loan.installments, cleanAmount);

  const repId = generateId('rep');
  const repCode = generateUniqueDocCode('LNP');
  const updatedRepayments = [
    ...loan.repayments,
    { id: repId, date, amount: cleanAmount, method: 'cash' as const, refNo: repCode, notes },
  ];

  const jeId = generateId('je');
  uow.set(
    'journal_entries',
    jeId,
    stripUndefined({
      id: jeId,
      entryNo: `JV-${repCode}`,
      date,
      type: 'daily',
      currencyCode: loan.currencyCode,
      exchangeRate: loan.exchangeRate,
      reference: loan.loanNo,
      sourceType: 'loan',
      sourceId: loan.id,
      description: `سداد قرض ${loan.loanNo} - ${loan.farmerName}`,
      isPosted: true,
      status: 'posted',
      lines: [
        {
          id: generateId('jl'),
          accountId: accCash.id,
          accountCode: accCash.code,
          accountName: accCash.name,
          partyType: 'cashbox',
          partyId: cashboxId,
          currencyCode: loan.currencyCode,
          exchangeRate: loan.exchangeRate,
          debit: cleanAmount,
          credit: 0,
          description: `تحصيل سداد قرض ${loan.loanNo}`,
        },
        {
          id: generateId('jl'),
          accountId: accLoans.id,
          accountCode: accLoans.code,
          accountName: accLoans.name,
          partyType: 'supplier',
          partyId: loan.farmerId,
          partyName: loan.farmerName,
          currencyCode: loan.currencyCode,
          exchangeRate: loan.exchangeRate,
          debit: 0,
          credit: cleanAmount,
          description: `تخفيض رصيد قرض ${loan.loanNo}`,
        },
      ],
      orgId: tenantOrgId,
      branchId: branchId || undefined,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdBy: actor.uid,
      createdAt: repo.serverNow(),
      updatedAt: repo.serverNow(),
    })
  );

  uow.update('loans', loan.id, {
    paidAmount: newPaid,
    remainingAmount: newRemaining,
    installments: updatedInstallments,
    repayments: updatedRepayments,
    updatedAt: repo.serverNow(),
  });

  try {
    await uow.commit();
    await recordAuditLog({
      action: 'LOAN_REPAYMENT',
      entityType: 'loans',
      entityId: loan.id,
      summary: `سداد ${cleanAmount} من القرض ${loan.loanNo} للمزارع ${loan.farmerName}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `loans/${loan.id}`);
  }
}

export async function postDraftLoan(loan: FarmerLoan) {
  if (loan.isPosted && loan.status === 'posted') {
    throw new Error('القرض مرحّل مسبقاً.');
  }
  await createAndPostLoan(loan, true);
}

export async function reverseLoan(loan: FarmerLoan) {
  const actor = getActorInfo();
  const tenantOrgId = loan.orgId || getActiveOrgId();
  const branchId = loan.branchId || getActiveBranchId();
  if (!loan.isPosted || loan.status !== 'posted') {
    throw new Error('يمكن عكس القروض المرحلة فقط.');
  }
  if (loan.paidAmount > 0 || loan.settlementId) {
    throw new Error('لا يمكن عكس قرض عليه مدفوعات سابقة أو تسوية.');
  }

  const repo = getActiveRepository();
  const uow = repo.createUnitOfWork();
  if (loan.journalEntryId) {
    const origJe = await repo.getById<JournalEntry>('journal_entries', loan.journalEntryId);
    if (origJe) {
      const revId = generateId('je');
      uow.set(
        'journal_entries',
        revId,
        stripUndefined({
          id: revId,
          entryNo: `REV-${origJe.entryNo}`,
          date: new Date().toISOString().slice(0, 10),
          type: 'adjustment',
          currencyCode: origJe.currencyCode,
          exchangeRate: origJe.exchangeRate,
          reference: loan.loanNo,
          sourceType: 'loan',
          sourceId: loan.id,
          description: `عكس قرض رقم ${loan.loanNo}`,
          isPosted: true,
          status: 'posted',
          lines: origJe.lines.map((l) => ({
            ...l,
            id: generateId('jl'),
            debit: l.credit,
            credit: l.debit,
            description: `عكس: ${l.description}`,
          })),
          orgId: tenantOrgId,
          branchId: branchId || undefined,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          createdBy: actor.uid,
          createdAt: repo.serverNow(),
          updatedAt: repo.serverNow(),
        })
      );
    }
  }

  if (loan.kind === 'in_kind' && loan.item && loan.qty) {
    const movId = generateId('mov');
    uow.set(
      'inventory_movements',
      movId,
      stripUndefined({
        id: movId,
        movementNo: `LN-REV-${loan.loanNo}`,
        date: new Date().toISOString().slice(0, 10),
        type: 'return',
        ownership: 'agency_owned',
        warehouse: loan.warehouse || 'المخزن الرئيسي - الوكالة',
        batchNo: loan.loanNo,
        item: loan.item,
        unit: loan.unit || 'سلة',
        qtyIn: roundDecimal(loan.qty, 3),
        qtyOut: 0,
        unitCost: roundMoney(loan.unitCost || 0),
        farmerId: loan.farmerId,
        farmerName: loan.farmerName,
        sourceType: 'loan',
        sourceId: loan.id,
        sourceRef: loan.loanNo,
        notes: `إرجاع مخزني عند عكس القرض العيني ${loan.loanNo}`,
        status: 'posted',
        orgId: tenantOrgId,
        branchId: branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: actor.uid,
        createdAt: repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
  }

  uow.update('loans', loan.id, {
    status: 'reversed',
    isPosted: false,
    updatedAt: repo.serverNow(),
  });

  try {
    await uow.commit();
    await recordAuditLog({
      action: 'REVERSE_LOAN',
      entityType: 'loans',
      entityId: loan.id,
      summary: `عكس القرض رقم ${loan.loanNo} للمزارع ${loan.farmerName}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `loans/${loan.id}`);
  }
}

export async function rescheduleLoan(loan: FarmerLoan, newDueDate: string) {
  const tenantOrgId = loan.orgId || getActiveOrgId();
  const repo = getActiveRepository();
  const updatedInstallments = loan.installments.map((inst) =>
    inst.status === 'paid' ? inst : { ...inst, dueDate: newDueDate }
  );
  try {
    await repo.updateFields('loans', loan.id, {
      installments: updatedInstallments,
      updatedAt: repo.serverNow(),
    });
    await recordAuditLog({
      action: 'RESCHEDULE_LOAN',
      entityType: 'loans',
      entityId: loan.id,
      summary: `إعادة جدولة الأقساط المتبقية للقرض ${loan.loanNo} إلى تاريخ ${newDueDate}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.UPDATE, `loans/${loan.id}`);
  }
}
