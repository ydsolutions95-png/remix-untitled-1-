import { OperationType } from '../../lib/firebase';
import { getActiveRepository } from '../../repositories';
import {
  ConsignmentInvoice,
  FarmerLoan,
  FarmerSettlement,
  JournalEntry,
  JournalEntryLine,
} from '../../types/accounting';
import {
  allocateLoanRepayment,
  calculateJournalBalance,
  generateId,
  generateUniqueDocCode,
  roundMoney,
} from '../../utils/format';
import {
  assertForeignKey,
  assertNonNegativeDecimal,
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

export async function postFarmerSettlement(settlement: FarmerSettlement) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  await assertUniqueField('settlements', tenantOrgId, 'settlementNo', settlement.settlementNo, settlement.id, 'رقم التسوية');
  const existingSt = await repo.getById<FarmerSettlement>('settlements', settlement.id);
  if (existingSt?.isPosted) {
    throw new Error('التسوية معتمدة ومرحّلة مسبقاً.');
  }

  await assertForeignKey('farmers', settlement.farmerId, tenantOrgId, 'المزارع');
  if (settlement.cashboxId) {
    await assertForeignKey('cashboxes', settlement.cashboxId, tenantOrgId, 'الصندوق');
  }
  assertNonNegativeDecimal(settlement.paidNow, 'المبلغ المصروف', 2);
  assertNonNegativeDecimal(settlement.loansDeducted, 'القروض المخصومة', 2);

  const uow = repo.createUnitOfWork();

  for (const invId of settlement.invoiceIds) {
    const invData = await repo.getById<ConsignmentInvoice>('invoices', invId);
    if (!invData || invData.orgId !== tenantOrgId) {
      throw new Error('انتهاك سلامة المرجع أو عزل الشركات لإحدى الفواتير المختارة.');
    }
    if (!invData.isPosted || invData.status !== 'posted') {
      throw new Error(`الفاتورة ${invData.refNo} غير مرحّلة ولا يمكن تسويتها.`);
    }
    if (invData.farmerId !== settlement.farmerId) {
      throw new Error(`الفاتورة ${invData.refNo} تخص مزارعاً آخر.`);
    }
    if (invData.settlementId) {
      throw new Error(`الفاتورة ${invData.refNo} مسوّاة مسبقاً ولا يمكن خصمها أو تسويتها مرتين.`);
    }
    uow.update('invoices', invId, {
      settlementId: settlement.id,
      updatedAt: repo.serverNow(),
    });
  }

  for (const loanId of settlement.loanIds) {
    const ln = await repo.getById<FarmerLoan>('loans', loanId);
    if (!ln) {
      throw new Error('أحد القروض المختارة للتسوية غير موجود.');
    }
    if (ln.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات لأحد القروض المختارة.');
    }
    if (!ln.isPosted || ln.status !== 'posted') {
      throw new Error(`القرض ${ln.loanNo} غير مرحّل ولا يمكن تسويته.`);
    }
    if (ln.farmerId !== settlement.farmerId) {
      throw new Error(`القرض ${ln.loanNo} يخص مزارعاً آخر.`);
    }
    if (ln.settlementId) {
      throw new Error(`القرض ${ln.loanNo} تمت تسويته مسبقاً.`);
    }
    const settledLoanAmt = roundMoney(Number(ln.remainingAmount) || 0);
    const { updatedInstallments } = allocateLoanRepayment(ln.installments || [], settledLoanAmt);
    const nextRepayments = [
      ...(ln.repayments || []),
      ...(settledLoanAmt > 0
        ? [
            {
              id: generateId('rep'),
              date: settlement.date,
              amount: settledLoanAmt,
              method: 'settlement' as const,
              refNo: settlement.settlementNo,
              notes: `سداد عبر تسوية المزارع ${settlement.settlementNo}`,
            },
          ]
        : []),
    ];
    uow.update('loans', loanId, {
      settlementId: settlement.id,
      paidAmount: roundMoney(ln.amount),
      remainingAmount: 0,
      installments: updatedInstallments,
      repayments: nextRepayments,
      updatedAt: repo.serverNow(),
    });
  }

  const [accAp, accCash, accLoans] = await Promise.all([
    resolveTenantAccount(tenantOrgId, '2101', 'acc_2101', 'ذمم الموردين وأمانات المزارعين'),
    resolveTenantAccount(tenantOrgId, '1101', 'acc_1101', 'الصناديق والنقدية'),
    resolveTenantAccount(tenantOrgId, '1104', 'acc_1104', 'قروض وسلف المزارعين'),
  ]);

  const jeId = generateId('je');
  const jeLines: JournalEntryLine[] = [];
  if (settlement.paidNow > 0) {
    jeLines.push({
      id: generateId('jl'),
      accountId: accAp.id,
      accountCode: accAp.code,
      accountName: accAp.name,
      partyType: 'supplier',
      partyId: settlement.farmerId,
      partyName: settlement.farmerName,
      currencyCode: settlement.currencyCode,
      exchangeRate: settlement.exchangeRate,
      debit: roundMoney(settlement.paidNow),
      credit: 0,
      description: `صرف تسوية ${settlement.settlementNo} للمزارع ${settlement.farmerName}`,
    });
    jeLines.push({
      id: generateId('jl'),
      accountId: accCash.id,
      accountCode: accCash.code,
      accountName: accCash.name,
      partyType: 'cashbox',
      partyId: settlement.cashboxId,
      currencyCode: settlement.currencyCode,
      exchangeRate: settlement.exchangeRate,
      debit: 0,
      credit: roundMoney(settlement.paidNow),
      description: `صرف نقدي لتسوية ${settlement.settlementNo}`,
    });
  }
  if (settlement.loansDeducted > 0) {
    jeLines.push({
      id: generateId('jl'),
      accountId: accAp.id,
      accountCode: accAp.code,
      accountName: accAp.name,
      partyType: 'supplier',
      partyId: settlement.farmerId,
      partyName: settlement.farmerName,
      currencyCode: settlement.currencyCode,
      exchangeRate: settlement.exchangeRate,
      debit: roundMoney(settlement.loansDeducted),
      credit: 0,
      description: `خصم قروض ضمن تسوية ${settlement.settlementNo}`,
    });
    jeLines.push({
      id: generateId('jl'),
      accountId: accLoans.id,
      accountCode: accLoans.code,
      accountName: accLoans.name,
      partyType: 'supplier',
      partyId: settlement.farmerId,
      partyName: settlement.farmerName,
      currencyCode: settlement.currencyCode,
      exchangeRate: settlement.exchangeRate,
      debit: 0,
      credit: roundMoney(settlement.loansDeducted),
      description: `سداد قروض من مستحقات المزارع - ${settlement.settlementNo}`,
    });
  }

  if (jeLines.length > 0) {
    uow.set(
      'journal_entries',
      jeId,
      stripUndefined({
        id: jeId,
        entryNo: `JV-${settlement.settlementNo}`,
        date: settlement.date,
        type: 'daily',
        currencyCode: settlement.currencyCode,
        exchangeRate: settlement.exchangeRate,
        reference: settlement.settlementNo,
        sourceType: 'settlement',
        sourceId: settlement.id,
        description: `ترحيل تسوية المزارع ${settlement.farmerName}`,
        isPosted: true,
        status: 'posted',
        lines: jeLines,
        orgId: tenantOrgId,
        branchId: branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: actor.uid,
        createdAt: repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
  }

  uow.set(
    'settlements',
    settlement.id,
    stripUndefined({
      ...settlement,
      grossSales: roundMoney(settlement.grossSales),
      discounts: roundMoney(settlement.discounts),
      agencyCommission: roundMoney(settlement.agencyCommission),
      brokerCommission: roundMoney(settlement.brokerCommission),
      expenses: roundMoney(settlement.expenses),
      advances: roundMoney(settlement.advances),
      loansDeducted: roundMoney(settlement.loansDeducted),
      previousPayments: roundMoney(settlement.previousPayments),
      creditAdjustments: roundMoney(settlement.creditAdjustments),
      netPayable: roundMoney(settlement.netPayable),
      paidNow: roundMoney(settlement.paidNow),
      remainingBalance: roundMoney(settlement.remainingBalance),
      status: 'posted',
      isPosted: true,
      journalEntryId: jeLines.length > 0 ? jeId : undefined,
      orgId: tenantOrgId,
      branchId: settlement.branchId || branchId || undefined,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdBy: actor.uid,
      createdAt: repo.serverNow(),
      updatedAt: repo.serverNow(),
    })
  );

  if (jeLines.length > 0) {
    const bal = calculateJournalBalance(jeLines, settlement.exchangeRate);
    if (!bal.isBalanced) {
      throw new Error(`القيد المحاسبي الناتج عن التسوية غير متوازن (الفرق: ${bal.diff}).`);
    }
  }

  try {
    await uow.commit();
    await recordAuditLog({
      action: 'POST_SETTLEMENT',
      entityType: 'settlements',
      entityId: settlement.id,
      summary: `اعتماد وترحيل تسوية ${settlement.settlementNo} للمزارع ${settlement.farmerName} (المصروف: ${settlement.paidNow})`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `settlements/${settlement.id}`);
  }
}

export async function reverseFarmerSettlement(settlement: FarmerSettlement) {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  const freshSt = await repo.getById<FarmerSettlement>('settlements', settlement.id);
  const live = freshSt ? ({ ...settlement, ...freshSt } as FarmerSettlement) : settlement;
  const tenantOrgId = live.orgId || getActiveOrgId();
  const branchId = live.branchId || getActiveBranchId();

  if (!live.isPosted || live.status !== 'posted') {
    throw new Error('يمكن عكس التسويات المعتمدة والمرحّلة فقط.');
  }

  const uow = repo.createUnitOfWork();

  if (live.journalEntryId) {
    const origJe = await repo.getById<JournalEntry>('journal_entries', live.journalEntryId);
    if (origJe) {
      const revId = generateId('je');
      uow.set(
        'journal_entries',
        revId,
        stripUndefined({
          id: revId,
          entryNo: `${generateUniqueDocCode('REV')}-${origJe.entryNo}`,
          date: new Date().toISOString().slice(0, 10),
          type: 'adjustment',
          currencyCode: origJe.currencyCode,
          exchangeRate: origJe.exchangeRate,
          reference: live.settlementNo,
          sourceType: 'settlement',
          sourceId: live.id,
          description: `عكس تسوية المزارع ${live.farmerName} رقم ${live.settlementNo}`,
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

  for (const invId of live.invoiceIds || []) {
    const inv = await repo.getById<ConsignmentInvoice>('invoices', invId);
    if (inv && inv.settlementId === live.id) {
      uow.update('invoices', invId, {
        settlementId: repo.clearFieldValue(),
        updatedAt: repo.serverNow(),
      });
    }
  }

  for (const loanId of live.loanIds || []) {
    const ln = await repo.getById<FarmerLoan>('loans', loanId);
    if (ln && ln.settlementId === live.id) {
      const remainingRepayments = (ln.repayments || []).filter(
        (r) => !(r.method === 'settlement' && r.refNo === live.settlementNo)
      );
      const restoredPaid = roundMoney(
        remainingRepayments.reduce((s, r) => s + (Number(r.amount) || 0), 0)
      );
      const restoredRemaining = roundMoney(Math.max(0, (Number(ln.amount) || 0) - restoredPaid));
      const resetInstallments = (ln.installments || []).map((inst) => ({
        ...inst,
        paidAmount: 0,
        status: 'pending' as const,
      }));
      const rebuiltInstallments = allocateLoanRepayment(resetInstallments, restoredPaid).updatedInstallments;

      uow.update('loans', loanId, {
        settlementId: repo.clearFieldValue(),
        paidAmount: restoredPaid,
        remainingAmount: restoredRemaining,
        repayments: remainingRepayments,
        installments: rebuiltInstallments,
        updatedAt: repo.serverNow(),
      });
    }
  }

  uow.update('settlements', live.id, {
    status: 'reversed',
    isPosted: false,
    updatedAt: repo.serverNow(),
  });

  try {
    await uow.commit();
    await recordAuditLog({
      action: 'REVERSE_SETTLEMENT',
      entityType: 'settlements',
      entityId: live.id,
      summary: `عكس تسوية المزارع ${live.farmerName} رقم ${live.settlementNo}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `settlements/${live.id}`);
  }
}
