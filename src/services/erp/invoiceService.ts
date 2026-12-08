import { OperationType } from '../../lib/firebase';
import { getActiveRepository } from '../../repositories';
import {
  ConsignmentInvoice,
  ConsignmentReceipt,
  InventoryMovement,
  InvoiceExpenseKey,
  JournalEntry,
  JournalEntryLine,
} from '../../types/accounting';
import {
  calculateInvoiceTotals,
  calculateJournalBalance,
  computeCashSaleNormalizedPaidAmount,
  generateId,
  generateUniqueDocCode,
  getInvoiceExpenseLabel,
  roundDecimal,
  roundMoney,
} from '../../utils/format';
import {
  assertCashboxOrCollectorForeignKey,
  assertCreditBuyerForeignKey,
  assertForeignKey,
  assertInvoiceRefNoSameSupplierOnly,
  assertNonNegativeDecimal,
  assertPositiveDecimal,
  CURRENT_SCHEMA_VERSION,
  getActiveBranchId,
  getActiveOrgId,
  getActorInfo,
  getCompanySettingsForOrg,
  recordAuditLog,
  resolveCashboxAccountingAccount,
  resolveTenantAccount,
  rethrowServiceError,
  stripUndefined,
} from './tenant';

export async function saveInvoiceDraft(invoice: ConsignmentInvoice, isNew: boolean) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    const existingData = (await repo.getById<Record<string, unknown>>('invoices', invoice.id)) || {};
    if (existingData.orgId && existingData.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: الفاتورة لا تنتمي للشركة النشطة.');
    }
    if (existingData.status === 'posted' || existingData.status === 'reversed') {
      throw new Error('لا يمكن تعديل فاتورة مرحلة مباشرة. قم بإلغاء الترحيل أو عمل عكس محاسبي.');
    }

    await assertInvoiceRefNoSameSupplierOnly(tenantOrgId, invoice.refNo, invoice.farmerId, invoice.id);
    if (invoice.farmerId) {
      await assertForeignKey('farmers', invoice.farmerId, tenantOrgId, 'المزارع');
    }
    const companySettings = await getCompanySettingsForOrg(tenantOrgId);
    if (invoice.cashboxId) {
      await assertCashboxOrCollectorForeignKey(
        invoice.cashboxId,
        tenantOrgId,
        companySettings.showCollectorsInCashboxes,
        'الصندوق / المتحصل'
      );
    }
    if (invoice.consignmentId) {
      await assertForeignKey('consignments', invoice.consignmentId, tenantOrgId, 'سند استلام الأمانة');
    }
    for (const cl of invoice.creditLines || []) {
      if (cl.customerId && cl.customerId.trim()) {
        await assertCreditBuyerForeignKey(cl.customerId, tenantOrgId, `العميل (${cl.customerName || cl.customerId})`);
      }
    }

    const sanitizedInvoice: ConsignmentInvoice = {
      ...invoice,
      exchangeRate: assertPositiveDecimal(invoice.exchangeRate || 1, 'سعر صرف الفاتورة', 4),
      commissionRate: assertNonNegativeDecimal(invoice.commissionRate, 'نسبة العمولة', 2),
      manualCommission:
        invoice.manualCommission !== null && invoice.manualCommission !== undefined
          ? assertNonNegativeDecimal(invoice.manualCommission, 'العمولة اليدوية', 2)
          : null,
      discounts: assertNonNegativeDecimal(invoice.discounts, 'الخصميات', 2),
      paidAmount: assertNonNegativeDecimal(invoice.paidAmount, 'المبلغ المسلم', 2),
      expenses: {
        bags: assertNonNegativeDecimal(invoice.expenses?.bags, 'الأكياس', 2),
        worker: assertNonNegativeDecimal(invoice.expenses?.worker, 'العمال', 2),
        gate: assertNonNegativeDecimal(invoice.expenses?.gate, 'البوابة', 2),
        cash: assertNonNegativeDecimal(invoice.expenses?.cash, 'نقدي', 2),
        guard: assertNonNegativeDecimal(invoice.expenses?.guard, 'الحراسة', 2),
      },
      cashLines: (invoice.cashLines || []).map((l) => ({
        ...l,
        qty: assertNonNegativeDecimal(l.qty, 'كمية البيع النقدي', 3),
        price: assertNonNegativeDecimal(l.price, 'سعر البيع النقدي', 2),
        exchangeRate: assertPositiveDecimal(l.exchangeRate || invoice.exchangeRate || 1, 'سعر صرف السطر', 4),
      })),
      creditLines: (invoice.creditLines || []).map((l) => ({
        ...l,
        qty: assertNonNegativeDecimal(l.qty, 'كمية البيع الآجل', 3),
        price: assertNonNegativeDecimal(l.price, 'سعر البيع الآجل', 2),
        fees: assertNonNegativeDecimal(l.fees, 'رسوم البيع الآجل', 2),
        exchangeRate: assertPositiveDecimal(l.exchangeRate || invoice.exchangeRate || 1, 'سعر صرف السطر', 4),
      })),
    };
    const sanitizedTotals = calculateInvoiceTotals(sanitizedInvoice);
    sanitizedInvoice.paidAmount = computeCashSaleNormalizedPaidAmount(
      sanitizedInvoice.saleType,
      sanitizedTotals.netPayable,
      sanitizedInvoice.paidAmount
    );

    await repo.upsert(
      'invoices',
      invoice.id,
      stripUndefined({
        ...sanitizedInvoice,
        isPosted: false,
        status: sanitizedInvoice.isSuspended
          ? 'pending_review'
          : sanitizedInvoice.status === 'approved'
            ? 'approved'
            : 'draft',
        orgId: tenantOrgId,
        branchId: (existingData.branchId as string | undefined) || invoice.branchId || branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: (existingData.createdBy as string | undefined) || actor.uid,
        createdAt: existingData.createdAt || repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: isNew ? 'CREATE_INVOICE' : 'UPDATE_INVOICE',
      entityType: 'invoices',
      entityId: invoice.id,
      summary: `${isNew ? 'إنشاء' : 'تحديث'} فاتورة مبيعات رقم ${invoice.refNo} للمزارع ${invoice.farmerName}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `invoices/${invoice.id}`);
  }
}

async function buildInvoiceJournalLines(
  invoice: ConsignmentInvoice,
  tenantOrgId: string
): Promise<JournalEntryLine[]> {
  const totals = calculateInvoiceTotals(invoice);
  const lines: JournalEntryLine[] = [];
  const rate = invoice.exchangeRate || 1;
  const companySettings = await getCompanySettingsForOrg(tenantOrgId);

  const [cashResolved, accAr, accRevComm, accRevFees, accBroker, accOpExp, accAp, orgBrokers] =
    await Promise.all([
      resolveCashboxAccountingAccount(invoice.cashboxId, tenantOrgId, companySettings),
      resolveTenantAccount(tenantOrgId, '1102', 'acc_1102', 'ذمم العملاء والتجار'),
      resolveTenantAccount(tenantOrgId, '4101', 'acc_4101', 'إيرادات عمولة الوكالة'),
      resolveTenantAccount(tenantOrgId, '4102', 'acc_4102', 'إيرادات رسوم البيع الآجل والخدمات'),
      resolveTenantAccount(tenantOrgId, '1103', 'acc_1103', 'سلف وعهد الدلالين والموظفين'),
      resolveTenantAccount(tenantOrgId, '5102', 'acc_5102', 'مصروفات تشغيلية وإدارية'),
      resolveTenantAccount(tenantOrgId, '2101', 'acc_2101', 'ذمم الموردين وأمانات المزارعين'),
      getActiveRepository().listByOrg<{ id: string; name?: string; deletedAt?: string | null }>(
        'brokers',
        tenantOrgId
      ),
    ]);

  const accCash = cashResolved.account;
  const matchedBroker = invoice.brokerName
    ? orgBrokers.find((b) => !b.deletedAt && b.name === invoice.brokerName)
    : undefined;

  if (totals.cashTotal > 0) {
    lines.push({
      id: generateId('jl'),
      accountId: accCash.id,
      accountCode: accCash.code,
      accountName: accCash.name,
      partyType: cashResolved.isCollector ? 'broker' : 'cashbox',
      partyId: cashResolved.isCollector ? cashResolved.collectorBrokerId : invoice.cashboxId,
      partyName:
        cashResolved.isCollector
          ? cashResolved.collectorName || 'متحصل'
          : cashResolved.cashboxName || invoice.brokerName || 'الصندوق',
      currencyCode: invoice.currencyCode,
      exchangeRate: rate,
      debit: totals.cashTotal,
      credit: 0,
      description: `مبيعات نقدية فاتورة ${invoice.refNo}`,
    });
  }

  if (totals.creditTotal > 0 || totals.creditFees > 0) {
    const customerGroups = new Map<
      string,
      { customerId: string; customerName: string; rawCredit: number; rawFees: number }
    >();

    for (const cLine of invoice.creditLines || []) {
      const lineRate = Number(cLine.exchangeRate) || rate;
      const lineCredit = ((Number(cLine.qty) || 0) * (Number(cLine.price) || 0) * lineRate) / rate;
      const lineFees = ((Number(cLine.fees) || 0) * lineRate) / rate;
      const custKey = cLine.customerId || `anon_${cLine.customerName || 'customer'}`;
      const prev = customerGroups.get(custKey) || {
        customerId: cLine.customerId || '',
        customerName: cLine.customerName || 'عميل آجل',
        rawCredit: 0,
        rawFees: 0,
      };
      prev.rawCredit += lineCredit;
      prev.rawFees += lineFees;
      customerGroups.set(custKey, prev);
    }

    const groupedList = Array.from(customerGroups.values());
    if (totals.creditTotal > 0) {
      if (groupedList.length === 0) {
        lines.push({
          id: generateId('jl'),
          accountId: accAr.id,
          accountCode: accAr.code,
          accountName: accAr.name,
          partyType: 'none',
          currencyCode: invoice.currencyCode,
          exchangeRate: rate,
          debit: totals.creditTotal,
          credit: 0,
          description: `مبيعات آجلة فاتورة ${invoice.refNo}`,
        });
      } else {
        const roundedCredits = groupedList.map((g) => roundMoney(g.rawCredit));
        const creditDrift = roundMoney(
          totals.creditTotal - roundedCredits.reduce((s, v) => s + v, 0)
        );
        if (Math.abs(creditDrift) >= 0.01 && roundedCredits.length > 0) {
          roundedCredits[0] = roundMoney(roundedCredits[0] + creditDrift);
        }
        groupedList.forEach((g, idx) => {
          const amt = roundedCredits[idx];
          if (amt > 0) {
            lines.push({
              id: generateId('jl'),
              accountId: accAr.id,
              accountCode: accAr.code,
              accountName: accAr.name,
              partyType: 'customer',
              partyId: g.customerId || undefined,
              partyName: g.customerName,
              currencyCode: invoice.currencyCode,
              exchangeRate: rate,
              debit: amt,
              credit: 0,
              description: `مبيعات آجلة للعميل ${g.customerName} - فاتورة ${invoice.refNo}`,
            });
          }
        });
      }
    }

    if (totals.creditFees > 0) {
      if (groupedList.length === 0) {
        lines.push({
          id: generateId('jl'),
          accountId: accAr.id,
          accountCode: accAr.code,
          accountName: accAr.name,
          partyType: 'none',
          currencyCode: invoice.currencyCode,
          exchangeRate: rate,
          debit: totals.creditFees,
          credit: 0,
          description: `رسوم مبيعات آجلة على العملاء فاتورة ${invoice.refNo}`,
        });
      } else {
        const roundedFees = groupedList.map((g) => roundMoney(g.rawFees));
        const feesDrift = roundMoney(
          totals.creditFees - roundedFees.reduce((s, v) => s + v, 0)
        );
        if (Math.abs(feesDrift) >= 0.01 && roundedFees.length > 0) {
          roundedFees[0] = roundMoney(roundedFees[0] + feesDrift);
        }
        groupedList.forEach((g, idx) => {
          const amt = roundedFees[idx];
          if (amt > 0) {
            lines.push({
              id: generateId('jl'),
              accountId: accAr.id,
              accountCode: accAr.code,
              accountName: accAr.name,
              partyType: 'customer',
              partyId: g.customerId || undefined,
              partyName: g.customerName,
              currencyCode: invoice.currencyCode,
              exchangeRate: rate,
              debit: amt,
              credit: 0,
              description: `رسوم مبيعات آجلة على العميل ${g.customerName} - فاتورة ${invoice.refNo}`,
            });
          }
        });
      }
      lines.push({
        id: generateId('jl'),
        accountId: accRevFees.id,
        accountCode: accRevFees.code,
        accountName: accRevFees.name,
        partyType: 'none',
        currencyCode: invoice.currencyCode,
        exchangeRate: rate,
        debit: 0,
        credit: totals.creditFees,
        description: `إيرادات رسوم المبيعات الآجلة فاتورة ${invoice.refNo}`,
      });
    }
  }

  if (totals.appliedCommission > 0) {
    lines.push({
      id: generateId('jl'),
      accountId: accRevComm.id,
      accountCode: accRevComm.code,
      accountName: accRevComm.name,
      partyType: 'none',
      currencyCode: invoice.currencyCode,
      exchangeRate: rate,
      debit: 0,
      credit: totals.appliedCommission,
      description: `عمولة الوكالة عن فاتورة ${invoice.refNo}`,
    });
  }

  if (totals.totalExpenses > 0) {
    const brokerPartyName = matchedBroker?.name || invoice.brokerName || 'الدلال';
    if (companySettings.postWithdrawalsAsLumpSum) {
      lines.push({
        id: generateId('jl'),
        accountId: accBroker.id,
        accountCode: accBroker.code,
        accountName: accBroker.name,
        partyType: 'broker',
        partyId: matchedBroker?.id || undefined,
        partyName: brokerPartyName,
        currencyCode: invoice.currencyCode,
        exchangeRate: rate,
        debit: 0,
        credit: totals.totalExpenses,
        description: `إجمالي مسحوبات فاتورة ${invoice.refNo}`,
      });
    } else {
      const expMap = invoice.expenses || { bags: 0, worker: 0, gate: 0, cash: 0, guard: 0 };
      const keys: InvoiceExpenseKey[] = ['bags', 'worker', 'gate', 'cash', 'guard'];
      for (const key of keys) {
        const amt = roundMoney(Number(expMap[key]) || 0);
        if (amt > 0) {
          const label = getInvoiceExpenseLabel(companySettings.invoiceExpenseRules, key);
          lines.push({
            id: generateId('jl'),
            accountId: accBroker.id,
            accountCode: accBroker.code,
            accountName: accBroker.name,
            partyType: 'broker',
            partyId: matchedBroker?.id || undefined,
            partyName: brokerPartyName,
            currencyCode: invoice.currencyCode,
            exchangeRate: rate,
            debit: 0,
            credit: amt,
            description: `${label} - فاتورة ${invoice.refNo}`,
          });
        }
      }
    }
  }

  if ((invoice.discounts || 0) > 0) {
    lines.push({
      id: generateId('jl'),
      accountId: accOpExp.id,
      accountCode: accOpExp.code,
      accountName: accOpExp.name,
      partyType: 'none',
      currencyCode: invoice.currencyCode,
      exchangeRate: rate,
      debit: 0,
      credit: roundMoney(invoice.discounts),
      description: `خصميات فاتورة ${invoice.refNo}`,
    });
  }

  if (totals.netPayable !== 0) {
    lines.push({
      id: generateId('jl'),
      accountId: accAp.id,
      accountCode: accAp.code,
      accountName: accAp.name,
      partyType: 'supplier',
      partyId: invoice.farmerId,
      partyName: invoice.farmerName,
      currencyCode: invoice.currencyCode,
      exchangeRate: rate,
      debit: totals.netPayable < 0 ? Math.abs(totals.netPayable) : 0,
      credit: totals.netPayable > 0 ? totals.netPayable : 0,
      description: `صافي مستحق المزارع ${invoice.farmerName} - فاتورة ${invoice.refNo}`,
    });
  }

  if ((invoice.paidAmount || 0) > 0) {
    lines.push({
      id: generateId('jl'),
      accountId: accAp.id,
      accountCode: accAp.code,
      accountName: accAp.name,
      partyType: 'supplier',
      partyId: invoice.farmerId,
      partyName: invoice.farmerName,
      currencyCode: invoice.currencyCode,
      exchangeRate: rate,
      debit: roundMoney(invoice.paidAmount),
      credit: 0,
      description: `مبلغ مسلم للمزارع عند البيع - فاتورة ${invoice.refNo}`,
    });
    lines.push({
      id: generateId('jl'),
      accountId: accCash.id,
      accountCode: accCash.code,
      accountName: accCash.name,
      partyType: cashResolved.isCollector ? 'broker' : 'cashbox',
      partyId: cashResolved.isCollector ? cashResolved.collectorBrokerId : invoice.cashboxId,
      partyName:
        cashResolved.isCollector
          ? cashResolved.collectorName || 'متحصل'
          : cashResolved.cashboxName || 'الصندوق',
      currencyCode: invoice.currencyCode,
      exchangeRate: rate,
      debit: 0,
      credit: roundMoney(invoice.paidAmount),
      description: `صرف نقدي للمزارع - فاتورة ${invoice.refNo}`,
    });
  }

  return lines;
}

export async function postOrToggleInvoice(invoice: ConsignmentInvoice, action: 'post' | 'reverse' | 'unpost') {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  const fresh = await repo.getById<ConsignmentInvoice>('invoices', invoice.id);
  const liveInvoice = fresh ? ({ ...invoice, ...fresh } as ConsignmentInvoice) : invoice;

  const tenantOrgId = liveInvoice.orgId || getActiveOrgId();
  const branchId = liveInvoice.branchId || getActiveBranchId();
  const uow = repo.createUnitOfWork();
  const totals = calculateInvoiceTotals(liveInvoice);

  if (action === 'post') {
    if (liveInvoice.isPosted && liveInvoice.status === 'posted') {
      throw new Error('الفاتورة مرحلة مسبقاً ولا يمكن تكرار ترحيلها.');
    }
    if (liveInvoice.status === 'reversed' || liveInvoice.status === 'cancelled') {
      throw new Error('لا يمكن ترحيل فاتورة معكوسة أو ملغاة.');
    }
    if (totals.totalSales <= 0) {
      throw new Error('لا يمكن ترحيل فاتورة بقيمة مبيعات صفرية.');
    }
    await assertForeignKey('farmers', liveInvoice.farmerId, tenantOrgId, 'المزارع');
    const companySettings = await getCompanySettingsForOrg(tenantOrgId);
    await assertCashboxOrCollectorForeignKey(
      liveInvoice.cashboxId,
      tenantOrgId,
      companySettings.showCollectorsInCashboxes,
      'الصندوق / المتحصل'
    );

    const baseEntryNo = liveInvoice.entryNo || `JV-${liveInvoice.refNo}`;
    let resolvedEntryNo = baseEntryNo;
    const conflict = await repo.findUniqueConflict(
      'journal_entries',
      tenantOrgId,
      'entryNo',
      resolvedEntryNo
    );
    if (conflict) {
      resolvedEntryNo = `${baseEntryNo}-${generateUniqueDocCode('U').slice(-6)}`;
    }

    const jeId = generateId('je');
    const jeLines = await buildInvoiceJournalLines(liveInvoice, tenantOrgId);
    const balance = calculateJournalBalance(jeLines, liveInvoice.exchangeRate);
    if (!balance.isBalanced) {
      throw new Error(`القيد المحاسبي الناتج عن الفاتورة غير متوازن (الفرق: ${balance.diff}).`);
    }

    const jeDoc: JournalEntry = {
      id: jeId,
      entryNo: resolvedEntryNo,
      date: liveInvoice.date,
      type: 'daily',
      currencyCode: liveInvoice.currencyCode,
      exchangeRate: liveInvoice.exchangeRate,
      reference: liveInvoice.refNo,
      sourceType: 'invoice',
      sourceId: liveInvoice.id,
      description: `ترحيل فاتورة مبيعات أمانة رقم ${liveInvoice.refNo} - ${liveInvoice.farmerName}`,
      isPosted: true,
      status: 'posted',
      lines: jeLines,
      orgId: tenantOrgId,
      branchId: branchId || undefined,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdBy: actor.uid,
    };

    uow.set(
      'journal_entries',
      jeId,
      stripUndefined({
        ...jeDoc,
        createdAt: repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );

    const movId = generateId('mov');
    const movDoc: InventoryMovement = {
      id: movId,
      movementNo: `INV-OUT-${liveInvoice.refNo}`,
      date: liveInvoice.date,
      type: 'issue',
      ownership: 'consignment',
      warehouse: 'المخزن الرئيسي - الوكالة',
      batchNo: liveInvoice.consignmentId || `B-${liveInvoice.refNo}`,
      item: liveInvoice.defaultItem || 'أصناف متنوعة',
      unit: liveInvoice.unit || 'سلة',
      qtyIn: 0,
      qtyOut: totals.totalQty,
      unitCost: totals.totalQty > 0 ? roundMoney(totals.totalSales / totals.totalQty) : 0,
      farmerId: liveInvoice.farmerId,
      farmerName: liveInvoice.farmerName,
      sourceType: 'invoice',
      sourceId: liveInvoice.id,
      sourceRef: liveInvoice.refNo,
      notes: `صرف مخزني آلي عند ترحيل فاتورة ${liveInvoice.refNo}`,
      status: 'posted',
      orgId: tenantOrgId,
      branchId: branchId || undefined,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdBy: actor.uid,
    };
    uow.set(
      'inventory_movements',
      movId,
      stripUndefined({
        ...movDoc,
        createdAt: repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );

    uow.update('invoices', liveInvoice.id, {
      entryNo: resolvedEntryNo,
      isPosted: true,
      isSuspended: false,
      status: 'posted',
      journalEntryId: jeId,
      updatedAt: repo.serverNow(),
    });

    if (liveInvoice.consignmentId && totals.totalQty > 0) {
      const cons = await repo.getById<ConsignmentReceipt>('consignments', liveInvoice.consignmentId);
      if (cons) {
        const nextSold = roundMoney((Number(cons.soldCount) || 0) + totals.totalQty);
        const nextRemaining = Math.max(0, roundMoney((Number(cons.packageCount) || 0) - nextSold));
        uow.update('consignments', liveInvoice.consignmentId, {
          soldCount: nextSold,
          remainingCount: nextRemaining,
          updatedAt: repo.serverNow(),
        });
      }
    }
  } else {
    if (!liveInvoice.isPosted || liveInvoice.status !== 'posted') {
      throw new Error('لا يمكن عكس أو إلغاء ترحيل فاتورة غير مرحّلة.');
    }
    if (liveInvoice.settlementId) {
      throw new Error('لا يمكن عكس أو إلغاء ترحيل فاتورة مرتبطة بتسوية معتمدة. قم بعكس التسوية أولاً.');
    }

    if (liveInvoice.journalEntryId) {
      const origJe = await repo.getById<JournalEntry>('journal_entries', liveInvoice.journalEntryId);
      if (origJe) {
        const revId = generateId('je');
        const revLines = origJe.lines.map((l) => ({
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
            entryNo: `${generateUniqueDocCode('REV')}-${origJe.entryNo}`,
            date: new Date().toISOString().slice(0, 10),
            type: 'adjustment',
            currencyCode: origJe.currencyCode,
            exchangeRate: origJe.exchangeRate,
            reference: liveInvoice.refNo,
            sourceType: 'invoice',
            sourceId: liveInvoice.id,
            description: `عكس ترحيل فاتورة رقم ${liveInvoice.refNo}`,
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
      }
    }

    if (totals.totalQty > 0) {
      const retMovId = generateId('mov');
      const retMov: InventoryMovement = {
        id: retMovId,
        movementNo: generateUniqueDocCode(`REV-${liveInvoice.refNo}`),
        date: new Date().toISOString().slice(0, 10),
        type: 'return',
        ownership: 'consignment',
        warehouse: 'المخزن الرئيسي - الوكالة',
        batchNo: liveInvoice.consignmentId || `B-${liveInvoice.refNo}`,
        item: liveInvoice.defaultItem || 'أصناف متنوعة',
        unit: liveInvoice.unit || 'سلة',
        qtyIn: totals.totalQty,
        qtyOut: 0,
        unitCost: totals.totalQty > 0 ? roundMoney(totals.totalSales / totals.totalQty) : 0,
        farmerId: liveInvoice.farmerId,
        farmerName: liveInvoice.farmerName,
        sourceType: 'invoice',
        sourceId: liveInvoice.id,
        sourceRef: liveInvoice.refNo,
        notes: `إرجاع كميات للمخزن عند ${action === 'reverse' ? 'عكس' : 'إلغاء ترحيل'} فاتورة ${liveInvoice.refNo}`,
        status: 'posted',
        orgId: tenantOrgId,
        branchId: branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: actor.uid,
      };
      uow.set(
        'inventory_movements',
        retMovId,
        stripUndefined({
          ...retMov,
          createdAt: repo.serverNow(),
          updatedAt: repo.serverNow(),
        })
      );
    }

    if (liveInvoice.consignmentId && totals.totalQty > 0) {
      const cons = await repo.getById<ConsignmentReceipt>('consignments', liveInvoice.consignmentId);
      if (cons) {
        const nextSold = Math.max(0, roundMoney((Number(cons.soldCount) || 0) - totals.totalQty));
        const nextRemaining = Math.max(0, roundMoney((Number(cons.packageCount) || 0) - nextSold));
        uow.update('consignments', liveInvoice.consignmentId, {
          soldCount: nextSold,
          remainingCount: nextRemaining,
          updatedAt: repo.serverNow(),
        });
      }
    }

    uow.update('invoices', liveInvoice.id, {
      isPosted: false,
      status: action === 'reverse' ? 'reversed' : 'draft',
      journalEntryId: action === 'unpost' ? repo.clearFieldValue() : liveInvoice.journalEntryId,
      updatedAt: repo.serverNow(),
    });
  }

  try {
    await uow.commit();
    await recordAuditLog({
      action: action === 'post' ? 'POST_INVOICE' : action === 'reverse' ? 'REVERSE_INVOICE' : 'UNPOST_INVOICE',
      entityType: 'invoices',
      entityId: liveInvoice.id,
      summary: `${action === 'post' ? 'ترحيل' : action === 'reverse' ? 'عكس' : 'إلغاء ترحيل'} فاتورة ${liveInvoice.refNo}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `invoices/${liveInvoice.id}`);
  }
}

export async function updateInvoiceWorkflowStatus(
  invoice: ConsignmentInvoice,
  nextStatus: 'draft' | 'pending_review' | 'approved' | 'cancelled',
  reason?: string
) {
  if (invoice.isPosted || invoice.status === 'posted') {
    throw new Error('لا يمكن تغيير حالة فاتورة مرحلة. قم بإلغاء الترحيل أو العكس المحاسبي أولاً.');
  }
  const repo = getActiveRepository();
  try {
    await repo.updateFields('invoices', invoice.id, {
      status: nextStatus,
      isSuspended: nextStatus === 'pending_review',
      updatedAt: repo.serverNow(),
    });
    const labels: Record<string, string> = {
      draft: 'إرجاع للمسودة',
      pending_review: 'تعليق للمراجعة',
      approved: 'اعتماد',
      cancelled: 'إلغاء',
    };
    await recordAuditLog({
      action: `INVOICE_${nextStatus.toUpperCase()}`,
      entityType: 'invoices',
      entityId: invoice.id,
      summary: `${labels[nextStatus]} الفاتورة رقم ${invoice.refNo}`,
      reason,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.UPDATE, `invoices/${invoice.id}`);
  }
}

export async function recordInvoiceSalesReturn(params: {
  invoice: ConsignmentInvoice;
  item: string;
  qty: number;
  price: number;
  refundTarget: 'cash' | 'customer';
  customerId?: string;
  customerName?: string;
  date: string;
  notes: string;
}) {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  const { invoice, item, qty, price, refundTarget, customerId, customerName, date, notes } = params;
  const tenantOrgId = invoice.orgId || getActiveOrgId();
  const branchId = invoice.branchId || getActiveBranchId();
  if (!invoice.isPosted || invoice.status !== 'posted') {
    throw new Error('يمكن تسجيل مرتجع مبيعات للفواتير المرحلة فقط.');
  }
  if (invoice.settlementId) {
    throw new Error('لا يمكن تسجيل مرتجع على فاتورة مشمولة في تسوية معتمدة.');
  }
  const cleanQty = assertPositiveDecimal(qty, 'كمية المرتجع', 3);
  const cleanPrice = assertPositiveDecimal(price, 'سعر المرتجع', 2);

  const invoiceTotals = calculateInvoiceTotals(invoice);
  const existingReturns = await repo.listByOrg<InventoryMovement>('inventory_movements', tenantOrgId, [
    { field: 'sourceId', op: '==', value: invoice.id },
  ]);
  const alreadyReturnedQty = existingReturns.reduce((sum, m) => {
    if (!m.deletedAt && m.type === 'return' && m.status === 'posted') {
      return sum + (Number(m.qtyIn) || 0);
    }
    return sum;
  }, 0);
  const remainingReturnable = roundDecimal(Math.max(0, invoiceTotals.totalQty - alreadyReturnedQty), 3);
  if (cleanQty > remainingReturnable + 0.0001) {
    throw new Error(`كمية المرتجع (${cleanQty}) تتجاوز الكمية القابلة للإرجاع المتبقية في الفاتورة (${remainingReturnable}).`);
  }

  const returnTotal = roundMoney(cleanQty * cleanPrice);
  const rate = invoice.exchangeRate || 1;
  const uow = repo.createUnitOfWork();
  const docCode = generateUniqueDocCode(`RET-${invoice.refNo}`);

  const companySettings = await getCompanySettingsForOrg(tenantOrgId);
  const [accAp, cashResolved, accAr] = await Promise.all([
    resolveTenantAccount(tenantOrgId, '2101', 'acc_2101', 'ذمم الموردين وأمانات المزارعين'),
    resolveCashboxAccountingAccount(invoice.cashboxId, tenantOrgId, companySettings),
    resolveTenantAccount(tenantOrgId, '1102', 'acc_1102', 'ذمم العملاء والتجار'),
  ]);
  const accCash = cashResolved.account;

  const movId = generateId('mov');
  const movDoc: InventoryMovement = {
    id: movId,
    movementNo: docCode,
    date,
    type: 'return',
    ownership: 'consignment',
    warehouse: 'المخزن الرئيسي - الوكالة',
    batchNo: invoice.consignmentId || `B-${invoice.refNo}`,
    item,
    unit: invoice.unit || 'سلة',
    qtyIn: cleanQty,
    qtyOut: 0,
    unitCost: cleanPrice,
    farmerId: invoice.farmerId,
    farmerName: invoice.farmerName,
    sourceType: 'invoice',
    sourceId: invoice.id,
    sourceRef: invoice.refNo,
    notes: notes || `مرتجع مبيعات فاتورة ${invoice.refNo}`,
    status: 'posted',
    orgId: tenantOrgId,
    branchId: branchId || undefined,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdBy: actor.uid,
  };
  uow.set(
    'inventory_movements',
    movId,
    stripUndefined({ ...movDoc, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
  );

  if (invoice.consignmentId) {
    const cons = await repo.getById<ConsignmentReceipt>('consignments', invoice.consignmentId);
    if (cons) {
      const nextSold = Math.max(0, roundMoney((Number(cons.soldCount) || 0) - cleanQty));
      const nextRemaining = Math.max(0, roundMoney((Number(cons.packageCount) || 0) - nextSold));
      uow.update('consignments', invoice.consignmentId, {
        soldCount: nextSold,
        remainingCount: nextRemaining,
        updatedAt: repo.serverNow(),
      });
    }
  }

  const jeId = generateId('je');
  const jeLines: JournalEntryLine[] = [
    {
      id: generateId('jl'),
      accountId: accAp.id,
      accountCode: accAp.code,
      accountName: accAp.name,
      partyType: 'supplier',
      partyId: invoice.farmerId,
      partyName: invoice.farmerName,
      currencyCode: invoice.currencyCode,
      exchangeRate: rate,
      debit: returnTotal,
      credit: 0,
      description: `تخفيض استحقاق المزارع مقابل مرتجع مبيعات فاتورة ${invoice.refNo}`,
    },
    refundTarget === 'cash'
      ? {
          id: generateId('jl'),
          accountId: accCash.id,
          accountCode: accCash.code,
          accountName: accCash.name,
          partyType: 'cashbox',
          partyId: invoice.cashboxId,
          partyName: 'الصندوق',
          currencyCode: invoice.currencyCode,
          exchangeRate: rate,
          debit: 0,
          credit: returnTotal,
          description: `رد قيمة مرتجع نقدي فاتورة ${invoice.refNo}`,
        }
      : {
          id: generateId('jl'),
          accountId: accAr.id,
          accountCode: accAr.code,
          accountName: accAr.name,
          partyType: 'customer',
          partyId: customerId || '',
          partyName: customerName || 'عميل آجل',
          currencyCode: invoice.currencyCode,
          exchangeRate: rate,
          debit: 0,
          credit: returnTotal,
          description: `تخفيض ذمة العميل ${customerName || ''} لمرتجع فاتورة ${invoice.refNo}`,
        },
  ];

  uow.set(
    'journal_entries',
    jeId,
    stripUndefined({
      id: jeId,
      entryNo: `JV-${docCode}`,
      date,
      type: 'adjustment',
      currencyCode: invoice.currencyCode,
      exchangeRate: rate,
      reference: invoice.refNo,
      sourceType: 'invoice',
      sourceId: invoice.id,
      description: `قيد مرتجع مبيعات (${cleanQty} ${invoice.unit} ${item}) فاتورة ${invoice.refNo}`,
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

  try {
    await uow.commit();
    await recordAuditLog({
      action: 'SALES_RETURN',
      entityType: 'invoices',
      entityId: invoice.id,
      summary: `تسجيل مرتجع مبيعات ${cleanQty} ${invoice.unit} ${item} بقيمة ${returnTotal} على فاتورة ${invoice.refNo}`,
      reason: notes,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `invoices/${invoice.id}`);
  }
}
