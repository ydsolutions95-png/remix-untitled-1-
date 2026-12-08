import { OperationType } from '../../lib/firebase';
import { getActiveRepository } from '../../repositories';
import {
  Cashbox,
  CashboxClosure,
  ChartAccount,
  JournalEntry,
  JournalEntryLine,
  Voucher,
} from '../../types/accounting';
import { generateId, generateUniqueDocCode, roundDecimal, roundMoney } from '../../utils/format';
import {
  assertCashboxOrCollectorForeignKey,
  assertCreditBuyerForeignKey,
  assertForeignKey,
  assertPositiveDecimal,
  assertUniqueField,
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

export async function saveVoucherBatch(lines: Voucher[], postNow: boolean, removedIds: string[] = []) {
  const actor = getActorInfo();
  if (lines.length === 0) throw new Error('يجب إضافة سطر واحد على الأقل في السند.');

  const repo = getActiveRepository();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const first = lines[0];

  if (first.voucherNo && first.voucherNo.trim()) {
    const dupRows = await repo.listByOrg<Voucher>('vouchers', tenantOrgId, [
      { field: 'voucherNo', op: '==', value: first.voucherNo.trim() },
    ]);
    const conflict = dupRows.find((d) => !d.deletedAt && d.batchId !== first.batchId);
    if (conflict) {
      throw new Error(`قيد التكرار (Unique Constraint): رقم السند "${first.voucherNo}" مستخدم مسبقاً.`);
    }
  }

  const companySettings = await getCompanySettingsForOrg(tenantOrgId);

  for (const line of lines) {
    assertPositiveDecimal(line.amount, `مبلغ السند (${line.partyName})`, 2);
    assertPositiveDecimal(line.exchangeRate || 1, 'سعر الصرف', 4);
    if (line.cashboxId) {
      await assertCashboxOrCollectorForeignKey(
        line.cashboxId,
        tenantOrgId,
        companySettings.showCollectorsInCashboxes,
        'الصندوق / المتحصل'
      );
    }
    if (line.partyId && line.partyId.trim()) {
      if (line.partyType === 'customer') {
        await assertCreditBuyerForeignKey(line.partyId, tenantOrgId, `العميل (${line.partyName})`);
      } else if (line.partyType === 'supplier') {
        await assertForeignKey('farmers', line.partyId, tenantOrgId, `المزارع (${line.partyName})`);
      } else if (line.partyType === 'broker') {
        await assertForeignKey('brokers', line.partyId, tenantOrgId, `الدلال (${line.partyName})`);
      } else if (line.partyType === 'account') {
        await assertForeignKey('chart_accounts', line.partyId, tenantOrgId, `الحساب (${line.partyName})`);
      }
    }
  }

  const uow = repo.createUnitOfWork();
  let jeId: string | undefined;

  if (postNow) {
    jeId = generateId('je');
    const [accAr, accAp, accBrk, accExp, orgChartAccounts] = await Promise.all([
      resolveTenantAccount(tenantOrgId, '1102', 'acc_1102', 'ذمم العملاء والتجار'),
      resolveTenantAccount(tenantOrgId, '2101', 'acc_2101', 'ذمم الموردين وأمانات المزارعين'),
      resolveTenantAccount(tenantOrgId, '1103', 'acc_1103', 'سلف وعهد الدلالين والموظفين'),
      resolveTenantAccount(tenantOrgId, '5102', 'acc_5102', 'مصروفات تشغيلية وإدارية'),
      repo.listByOrg<ChartAccount>('chart_accounts', tenantOrgId),
    ]);

    const jeLines: JournalEntryLine[] = [];
    for (const line of lines) {
      const rate = line.exchangeRate || 1;
      const cashResolved = await resolveCashboxAccountingAccount(
        line.cashboxId,
        tenantOrgId,
        companySettings
      );
      const accCash = cashResolved.account;
      const cashPartyType: 'broker' | 'cashbox' = cashResolved.isCollector ? 'broker' : 'cashbox';
      const cashPartyId = cashResolved.isCollector ? cashResolved.collectorBrokerId : line.cashboxId;
      const cashPartyName = cashResolved.isCollector
        ? cashResolved.collectorName
        : cashResolved.cashboxName;

      let partyAcc =
        line.partyType === 'customer'
          ? accAr
          : line.partyType === 'supplier'
            ? accAp
            : line.partyType === 'broker'
              ? accBrk
              : accExp;

      if (line.partyType === 'account' && line.partyId) {
        const directAcc = orgChartAccounts.find((a) => a.id === line.partyId && !a.deletedAt);
        if (directAcc) {
          partyAcc = { id: directAcc.id, code: directAcc.code, name: directAcc.name };
        }
      }

      if (line.type === 'receipt') {
        jeLines.push({
          id: generateId('jl'),
          accountId: accCash.id,
          accountCode: accCash.code,
          accountName: accCash.name,
          partyType: cashPartyType,
          partyId: cashPartyId,
          partyName: cashPartyName,
          currencyCode: line.currencyCode,
          exchangeRate: rate,
          debit: roundMoney(line.amount),
          credit: 0,
          description: `سند قبض ${line.voucherNo} - ${line.partyName}`,
        });
        jeLines.push({
          id: generateId('jl'),
          accountId: partyAcc.id,
          accountCode: partyAcc.code,
          accountName: partyAcc.name,
          partyType: line.partyType === 'account' ? 'none' : line.partyType,
          partyId: line.partyId,
          partyName: line.partyName,
          currencyCode: line.currencyCode,
          exchangeRate: rate,
          debit: 0,
          credit: roundMoney(line.amount),
          description: line.notes || `قبض من ${line.partyName}`,
        });
      } else {
        jeLines.push({
          id: generateId('jl'),
          accountId: partyAcc.id,
          accountCode: partyAcc.code,
          accountName: partyAcc.name,
          partyType: line.partyType === 'account' ? 'none' : line.partyType,
          partyId: line.partyId,
          partyName: line.partyName,
          currencyCode: line.currencyCode,
          exchangeRate: rate,
          debit: roundMoney(line.amount),
          credit: 0,
          description: line.notes || `صرف إلى ${line.partyName}`,
        });
        jeLines.push({
          id: generateId('jl'),
          accountId: accCash.id,
          accountCode: accCash.code,
          accountName: accCash.name,
          partyType: cashPartyType,
          partyId: cashPartyId,
          partyName: cashPartyName,
          currencyCode: line.currencyCode,
          exchangeRate: rate,
          debit: 0,
          credit: roundMoney(line.amount),
          description: `سند صرف ${line.voucherNo} - ${line.partyName}`,
        });
      }
    }

    uow.set(
      'journal_entries',
      jeId,
      stripUndefined({
        id: jeId,
        entryNo: `JV-${first.voucherNo}`,
        date: first.date,
        type: 'daily',
        currencyCode: first.currencyCode,
        exchangeRate: first.exchangeRate,
        reference: first.voucherNo,
        sourceType: 'voucher',
        sourceId: first.batchId,
        description: `ترحيل ${first.type === 'receipt' ? 'سند قبض' : 'سند صرف'} رقم ${first.voucherNo}`,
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

  for (const remId of removedIds) {
    const remExisting = await repo.getById<Voucher>('vouchers', remId);
    if (remExisting && remExisting.status !== 'posted' && remExisting.orgId === tenantOrgId) {
      uow.delete('vouchers', remId);
    }
  }

  for (const line of lines) {
    const existing = (await repo.getById<Record<string, unknown>>('vouchers', line.id)) || {};
    uow.set(
      'vouchers',
      line.id,
      stripUndefined({
        ...line,
        amount: roundMoney(line.amount),
        exchangeRate: roundDecimal(line.exchangeRate || 1, 4),
        status: postNow ? 'posted' : 'draft',
        isPosted: postNow,
        journalEntryId: jeId || line.journalEntryId,
        orgId: tenantOrgId,
        branchId: (existing.branchId as string | undefined) || line.branchId || branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: (existing.createdBy as string | undefined) || actor.uid,
        createdAt: existing.createdAt || repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
  }

  try {
    await uow.commit();
    await recordAuditLog({
      action: postNow ? 'POST_VOUCHER' : 'SAVE_VOUCHER',
      entityType: 'vouchers',
      entityId: first.batchId,
      summary: `${postNow ? 'ترحيل' : 'حفظ'} ${first.type === 'receipt' ? 'سند قبض' : 'سند صرف'} رقم ${first.voucherNo} (${lines.length} أسطر)`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `vouchers/${first.batchId}`);
  }
}

export async function reverseVoucherBatch(lines: Voucher[]) {
  const actor = getActorInfo();
  if (lines.length === 0) return;
  const first = lines[0];
  const tenantOrgId = first.orgId || getActiveOrgId();
  const branchId = first.branchId || getActiveBranchId();
  if (!first.isPosted || first.status !== 'posted') {
    throw new Error('يمكن عكس السندات المرحلة فقط.');
  }

  const repo = getActiveRepository();
  const uow = repo.createUnitOfWork();
  if (first.journalEntryId) {
    const origJe = await repo.getById<JournalEntry>('journal_entries', first.journalEntryId);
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
          reference: first.voucherNo,
          sourceType: 'voucher',
          sourceId: first.batchId,
          description: `قيد عكسي للسند ${first.voucherNo}`,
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

  for (const line of lines) {
    uow.update('vouchers', line.id, {
      status: 'reversed',
      isPosted: false,
      updatedAt: repo.serverNow(),
    });
  }

  try {
    await uow.commit();
    await recordAuditLog({
      action: 'REVERSE_VOUCHER',
      entityType: 'vouchers',
      entityId: first.batchId,
      summary: `عكس محاسبي للسند رقم ${first.voucherNo}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `vouchers/${first.batchId}`);
  }
}

export async function transferBetweenCashboxes(params: {
  fromCashbox: Cashbox;
  toCashbox: Cashbox;
  amount: number;
  receivedAmount: number;
  fromRate: number;
  toRate: number;
  date: string;
  reference?: string;
  notes?: string;
}) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  const { fromCashbox, toCashbox, amount, receivedAmount, fromRate, toRate, date, reference, notes } = params;
  if (fromCashbox.id === toCashbox.id) {
    throw new Error('يجب اختيار صندوق أو بنك مختلف للتحويل إليه.');
  }
  const cleanAmount = assertPositiveDecimal(amount, 'مبلغ التحويل', 2);
  const cleanReceived = assertPositiveDecimal(receivedAmount, 'المبلغ المستلم', 2);
  await assertForeignKey('cashboxes', fromCashbox.id, tenantOrgId, 'الصندوق المحول منه');
  await assertForeignKey('cashboxes', toCashbox.id, tenantOrgId, 'الصندوق المحول إليه');

  const companySettings = await getCompanySettingsForOrg(tenantOrgId);
  const [fromAccRes, toAccRes, accRevFee, accOpExp] = await Promise.all([
    resolveCashboxAccountingAccount(fromCashbox.id, tenantOrgId, companySettings),
    resolveCashboxAccountingAccount(toCashbox.id, tenantOrgId, companySettings),
    resolveTenantAccount(tenantOrgId, '4102', 'acc_4102', 'إيرادات رسوم البيع الآجل والخدمات'),
    resolveTenantAccount(tenantOrgId, '5102', 'acc_5102', 'مصروفات تشغيلية وإدارية'),
  ]);
  const accCash = fromAccRes.account;
  const fromAcc = fromAccRes.account;
  const toAcc = toAccRes.account;

  const uow = repo.createUnitOfWork();
  const trCode = generateUniqueDocCode('TR').slice(3);
  const trOutNo = `TR-OUT-${trCode}`;
  const trInNo = `TR-IN-${trCode}`;
  const outId = generateId('v');
  const inId = generateId('v');
  const jeId = generateId('je');
  const outBase = roundMoney(cleanAmount * (fromRate || 1));
  const inBase = roundMoney(cleanReceived * (toRate || 1));
  const diffBase = roundMoney(inBase - outBase);

  const jeLines: JournalEntryLine[] = [
    {
      id: generateId('jl'),
      accountId: toAcc.id,
      accountCode: toAcc.code,
      accountName: toAcc.name,
      partyType: 'cashbox',
      partyId: toCashbox.id,
      partyName: toCashbox.name,
      currencyCode: toCashbox.currencyCode,
      exchangeRate: toRate || 1,
      debit: cleanReceived,
      credit: 0,
      description: `استلام تحويل نقدي/بنكي من ${fromCashbox.name}`,
    },
    {
      id: generateId('jl'),
      accountId: fromAcc.id,
      accountCode: fromAcc.code,
      accountName: fromAcc.name,
      partyType: 'cashbox',
      partyId: fromCashbox.id,
      partyName: fromCashbox.name,
      currencyCode: fromCashbox.currencyCode,
      exchangeRate: fromRate || 1,
      debit: 0,
      credit: cleanAmount,
      description: `تحويل نقدي/بنكي إلى ${toCashbox.name}`,
    },
  ];

  if (Math.abs(diffBase) >= 0.01) {
    if (diffBase > 0) {
      jeLines.push({
        id: generateId('jl'),
        accountId: accRevFee.id,
        accountCode: accRevFee.code,
        accountName: accRevFee.name,
        partyType: 'none',
        currencyCode: 'YER',
        exchangeRate: 1,
        debit: 0,
        credit: diffBase,
        description: `فروق عملة تحويل بين ${fromCashbox.name} و${toCashbox.name}`,
      });
    } else {
      jeLines.push({
        id: generateId('jl'),
        accountId: accOpExp.id,
        accountCode: accOpExp.code,
        accountName: accOpExp.name,
        partyType: 'none',
        currencyCode: 'YER',
        exchangeRate: 1,
        debit: Math.abs(diffBase),
        credit: 0,
        description: `رسوم / فروق عملة تحويل بين ${fromCashbox.name} و${toCashbox.name}`,
      });
    }
  }

  uow.set(
    'journal_entries',
    jeId,
    stripUndefined({
      id: jeId,
      entryNo: `JV-TR-${trCode}`,
      date,
      type: 'daily',
      currencyCode: 'YER',
      exchangeRate: 1,
      reference: reference || trOutNo,
      sourceType: 'voucher',
      sourceId: outId,
      description: `تحويل بين ${fromCashbox.name} و ${toCashbox.name}${notes ? ` - ${notes}` : ''}`,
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

  const outVoucher: Voucher = {
    id: outId,
    voucherNo: trOutNo,
    batchId: `trf_out_${trCode}`,
    type: 'payment',
    partyType: 'account',
    date,
    partyId: accCash.id,
    partyName: `تحويل إلى: ${toCashbox.name}`,
    amount: cleanAmount,
    currencyCode: fromCashbox.currencyCode,
    exchangeRate: fromRate || 1,
    cashboxId: fromCashbox.id,
    notes: notes || `تحويل صادر إلى ${toCashbox.name}${reference ? ` (مرجع: ${reference})` : ''}`,
    invoiceRef: 'TRANSFER',
    status: 'posted',
    isPosted: true,
    journalEntryId: jeId,
    orgId: tenantOrgId,
    branchId: branchId || undefined,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdBy: actor.uid,
  };

  const inVoucher: Voucher = {
    id: inId,
    voucherNo: trInNo,
    batchId: `trf_in_${trCode}`,
    type: 'receipt',
    partyType: 'account',
    date,
    partyId: accCash.id,
    partyName: `تحويل من: ${fromCashbox.name}`,
    amount: cleanReceived,
    currencyCode: toCashbox.currencyCode,
    exchangeRate: toRate || 1,
    cashboxId: toCashbox.id,
    notes: notes || `تحويل وارد من ${fromCashbox.name}${reference ? ` (مرجع: ${reference})` : ''}`,
    invoiceRef: 'TRANSFER',
    status: 'posted',
    isPosted: true,
    journalEntryId: jeId,
    orgId: tenantOrgId,
    branchId: branchId || undefined,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdBy: actor.uid,
  };

  uow.set('vouchers', outId, stripUndefined({ ...outVoucher, createdAt: repo.serverNow(), updatedAt: repo.serverNow() }));
  uow.set('vouchers', inId, stripUndefined({ ...inVoucher, createdAt: repo.serverNow(), updatedAt: repo.serverNow() }));

  try {
    await uow.commit();
    await recordAuditLog({
      action: 'CASHBOX_TRANSFER',
      entityType: 'vouchers',
      entityId: jeId,
      summary: `تحويل ${cleanAmount} ${fromCashbox.currencyCode} من ${fromCashbox.name} إلى ${toCashbox.name} (${cleanReceived} ${toCashbox.currencyCode})`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `vouchers/${outId}`);
  }
}

export async function saveCashboxClosure(closure: CashboxClosure) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    if (closure.closureNo && closure.closureNo.trim()) {
      await assertUniqueField('cashbox_closures', tenantOrgId, 'closureNo', closure.closureNo, closure.id, 'رقم الإقفال');
    }
    await assertForeignKey('cashboxes', closure.cashboxId, tenantOrgId, 'الصندوق');
    await repo.upsert(
      'cashbox_closures',
      closure.id,
      stripUndefined({
        ...closure,
        openingBalance: roundMoney(closure.openingBalance),
        totalReceipts: roundMoney(closure.totalReceipts),
        totalPayments: roundMoney(closure.totalPayments),
        expectedClosing: roundMoney(closure.expectedClosing),
        actualCounted: roundMoney(closure.actualCounted),
        variance: roundMoney(closure.variance),
        orgId: tenantOrgId,
        branchId: closure.branchId || branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: actor.uid,
        createdAt: repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: 'CASHBOX_CLOSURE',
      entityType: 'cashbox_closures',
      entityId: closure.id,
      summary: `إقفال يومية ${closure.cashboxName} بتاريخ ${closure.date} (الفارق: ${closure.variance})`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.CREATE, `cashbox_closures/${closure.id}`);
  }
}
