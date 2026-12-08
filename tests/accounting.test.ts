import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BrokerEmployee,
  Cashbox,
  ChartAccount,
  ConsignmentInvoice,
  CreditCustomer,
  Currency,
  CustomerGroup,
  FarmerLoan,
  FarmerSettlement,
  FarmerSupplier,
  JournalEntry,
  JournalEntryLine,
  SupplierGroup,
  Voucher,
} from '../src/types/accounting';
import {
  allocateLoanRepayment,
  buildCashboxOrCollectorOptions,
  calculateBrokerSummary,
  calculateInvoiceTotalDeductions,
  calculateInvoiceTotals,
  calculateJournalBalance,
  computeCashSaleNormalizedPaidAmount,
  computeCashboxStatement,
  computeCurrenciesReport,
  computeCustomerInvoicesReport,
  computeCustomerSalesDetailedReport,
  computeCustomerSalesSummaryReport,
  computeFeesReport,
  computeGeneralLedgerStatement,
  computeInvoiceExpenseRuleAmount,
  computeInvoiceExpensesFromRules,
  computeNextBackupRunAt,
  computePartyLastMovementWindow,
  computeSettlementSummary,
  computeSupplierInvoicesDetailedReport,
  computeSupplierInvoicesSummaryReport,
  computeTrialBalance,
  DEFAULT_BACKUP_SCHEDULE,
  DEFAULT_INVOICE_EXPENSE_RULES,
  DEFAULT_SYSTEM_SETTINGS,
  extractCollectorBrokerId,
  generateId,
  generateUniqueDocCode,
  generateUuid,
  getInvoiceExpenseLabel,
  groupSalesByItemAndPrice,
  isCollectorCashboxId,
  isValidInternationalPhone,
  isValidUuid,
  makeCollectorCashboxId,
  nextSortState,
  normalizeBackupSchedule,
  normalizeInternationalPhone,
  normalizeInvoiceExpenseRules,
  resolveInvoiceLineFee,
  resolveSystemSettings,
  roundDecimal,
  shiftIsoDateDays,
  shouldRunScheduledBackup,
  sortTableRows,
  toDecimal,
} from '../src/utils/format';
import { tafqeet } from '../src/utils/tafqeet';

const baseInvoice = (overrides: Partial<ConsignmentInvoice> = {}): ConsignmentInvoice => ({
  id: 'inv_test',
  refNo: '22900',
  entryNo: 'JV-22900',
  date: '2026-04-10',
  center: 'سوق شميلة المركزي',
  saleType: 'مختلط',
  accountNo: '2101-01',
  extraNo: '',
  farmerId: 'f_1',
  farmerName: 'مزارع اختبار',
  brokerName: 'خالد محمد',
  driverName: '',
  defaultItem: 'طماطم بلدي',
  unit: 'سلة',
  cashboxId: 'cb_1',
  currencyCode: 'YER',
  exchangeRate: 1,
  commissionRate: 5,
  commissionEnabled: true,
  manualCommission: null,
  isSuspended: false,
  isPosted: true,
  status: 'posted',
  pinItem: false,
  expenses: { bags: 1000, worker: 500, gate: 300, cash: 200, guard: 500 },
  discounts: 1500,
  paidAmount: 20000,
  notes: '',
  cashLines: [
    {
      id: 'cl1',
      item: 'طماطم بلدي',
      brokerName: 'خالد محمد',
      qty: 10,
      price: 5000,
      currencyCode: 'YER',
      exchangeRate: 1,
      date: '2026-04-10',
      sortOrder: 0,
    },
  ],
  creditLines: [
    {
      id: 'cr1',
      item: 'بطاطس',
      customerId: 'c_1',
      customerName: 'سوبرماركت',
      qty: 5,
      price: 10000,
      fees: 400,
      currencyCode: 'YER',
      exchangeRate: 1,
      date: '2026-04-10',
      sortOrder: 0,
    },
  ],
  orgId: 'farmer_trust_main',
  createdBy: 'test_uid',
  ...overrides,
});

test('calculateInvoiceTotals preserves exact mixed cash + credit + expenses + commission math', () => {
  const inv = baseInvoice();
  const totals = calculateInvoiceTotals(inv);

  assert.equal(totals.cashQty, 10);
  assert.equal(totals.cashTotal, 50000);
  assert.equal(totals.creditQty, 5);
  assert.equal(totals.creditFees, 400);
  assert.equal(totals.creditTotal, 50000);
  assert.equal(totals.totalQty, 15);
  assert.equal(totals.totalSales, 100000);
  assert.equal(totals.suggestedCommission, 5000);
  assert.equal(totals.appliedCommission, 5000);
  assert.equal(totals.totalExpenses, 2500);
  // netPayable = 100000 - 5000 - 2500 - 1500 = 91000
  assert.equal(totals.netPayable, 91000);
  // remainingBalance = 91000 - 20000 = 71000
  assert.equal(totals.remainingBalance, 71000);
});

test('calculateInvoiceTotals respects manual commission and disabled commission', () => {
  const manualInv = baseInvoice({ manualCommission: 6200 });
  const mTotals = calculateInvoiceTotals(manualInv);
  assert.equal(mTotals.suggestedCommission, 5000);
  assert.equal(mTotals.appliedCommission, 6200);
  assert.equal(mTotals.netPayable, 89800);

  const disabledInv = baseInvoice({ commissionEnabled: false, manualCommission: 6200 });
  const dTotals = calculateInvoiceTotals(disabledInv);
  assert.equal(dTotals.appliedCommission, 0);
  assert.equal(dTotals.netPayable, 96000);
});

test('calculateInvoiceTotals converts multi-currency cash and credit lines into invoice currency', () => {
  const inv = baseInvoice({
    currencyCode: 'SAR',
    exchangeRate: 140,
    expenses: { bags: 10, worker: 5, gate: 0, cash: 0, guard: 0 },
    discounts: 5,
    paidAmount: 100,
    cashLines: [
      {
        id: 'c1',
        item: 'طماطم بلدي',
        brokerName: 'خالد محمد',
        qty: 10,
        price: 1400, // 14000 YER / 140 = 100 SAR
        currencyCode: 'YER',
        exchangeRate: 1,
        date: '2026-04-10',
        sortOrder: 0,
      },
    ],
    creditLines: [
      {
        id: 'cr1',
        item: 'بطاطس',
        customerId: 'c_1',
        customerName: 'سوبرماركت',
        qty: 5,
        price: 20, // 100 SAR
        fees: 2, // 2 SAR
        currencyCode: 'SAR',
        exchangeRate: 140,
        date: '2026-04-10',
        sortOrder: 0,
      },
    ],
  });
  const totals = calculateInvoiceTotals(inv);
  assert.equal(totals.cashTotal, 100);
  assert.equal(totals.creditTotal, 100);
  assert.equal(totals.creditFees, 2);
  assert.equal(totals.totalSales, 200);
  assert.equal(totals.appliedCommission, 10); // 5% of 200
  assert.equal(totals.netPayable, 170); // 200 - 10 - 15 - 5
  assert.equal(totals.remainingBalance, 70); // 170 - 100
});

test('groupSalesByItemAndPrice aggregates identical item/price rows and converts currency', () => {
  const inv = baseInvoice({
    currencyCode: 'SAR',
    exchangeRate: 140,
    cashLines: [
      {
        id: '1',
        item: 'طماطم بلدي',
        brokerName: 'خالد',
        qty: 4,
        price: 14000,
        currencyCode: 'YER',
        exchangeRate: 1,
        date: '2026-04-10',
        sortOrder: 0,
      },
      {
        id: '2',
        item: 'طماطم بلدي',
        brokerName: 'خالد',
        qty: 6,
        price: 100,
        currencyCode: 'SAR',
        exchangeRate: 140,
        date: '2026-04-10',
        sortOrder: 1,
      },
    ],
    creditLines: [],
  });
  const grouped = groupSalesByItemAndPrice(inv);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].price, 100);
  assert.equal(grouped[0].qty, 10);
  assert.equal(grouped[0].total, 1000);
});

test('calculateBrokerSummary computes broker sales, deductions, and custody balance accurately', () => {
  const inv = baseInvoice({ status: 'posted' });
  const broker = {
    id: 'brk_1',
    code: 'B-01',
    name: 'خالد محمد',
    role: 'دلال / مندوب' as const,
    phone: '777000111',
    commissionShare: 20,
    openingBalance: 1000,
    orgId: 'farmer_trust_main',
    createdBy: 'test_uid',
  };
  const summary = calculateBrokerSummary(broker, [inv], []);
  assert.equal(summary.qty, 10);
  assert.equal(summary.cashSalesDebit, 50000);
  assert.equal(summary.discountsCredit, 1500);
  assert.equal(summary.withdrawals, 20000);
  assert.equal(summary.fees, 400);
  // balance = 1000 + 50000 - 1500 - 20000 - 400 = 29100
  assert.equal(summary.balance, 29100);
});

test('calculateJournalBalance validates balanced vs unbalanced lines and reversal symmetry', () => {
  const balanced: JournalEntryLine[] = [
    { id: '1', accountId: 'a1', accountCode: '1101', accountName: 'الصندوق', currencyCode: 'YER', exchangeRate: 1, debit: 5000, credit: 0, description: '' },
    { id: '2', accountId: 'a2', accountCode: '4101', accountName: 'العمولة', currencyCode: 'YER', exchangeRate: 1, debit: 0, credit: 5000, description: '' },
  ];
  const b1 = calculateJournalBalance(balanced, 1);
  assert.equal(b1.isBalanced, true);
  assert.equal(b1.diff, 0);

  // Reversing journal swaps debit/credit and remains balanced
  const reversed = balanced.map((l) => ({ ...l, debit: l.credit, credit: l.debit }));
  const bRev = calculateJournalBalance(reversed, 1);
  assert.equal(bRev.isBalanced, true);
  assert.equal(bRev.totalDebit, b1.totalCredit);
  assert.equal(bRev.totalCredit, b1.totalDebit);

  const unbalanced: JournalEntryLine[] = [
    balanced[0],
    { ...balanced[1], credit: 4500 },
  ];
  const b2 = calculateJournalBalance(unbalanced, 1);
  assert.equal(b2.isBalanced, false);
  assert.equal(b2.diff, 500);
});

test('allocateLoanRepayment allocates FIFO across installments accurately', () => {
  const installments = [
    { id: 'i1', dueDate: '2026-05-01', amount: 10000, paidAmount: 4000, status: 'partial' as const },
    { id: 'i2', dueDate: '2026-06-01', amount: 10000, paidAmount: 0, status: 'pending' as const },
    { id: 'i3', dueDate: '2026-07-01', amount: 10000, paidAmount: 0, status: 'pending' as const },
  ];
  const res = allocateLoanRepayment(installments, 9000);
  assert.equal(res.allocated, 9000);
  assert.equal(res.unallocated, 0);
  assert.equal(res.updatedInstallments[0].status, 'paid');
  assert.equal(res.updatedInstallments[0].paidAmount, 10000);
  assert.equal(res.updatedInstallments[1].status, 'partial');
  assert.equal(res.updatedInstallments[1].paidAmount, 3000);
  assert.equal(res.updatedInstallments[2].status, 'pending');
  assert.equal(res.updatedInstallments[2].paidAmount, 0);
});

test('computeSettlementSummary guards against double/over-deduction of loans', () => {
  const valid = computeSettlementSummary(91000, 15000, 50000);
  assert.equal(valid.totalAfterLoans, 76000);
  assert.equal(valid.remainingCredit, 26000);
  assert.equal(valid.isValid, true);

  const overDeducted = computeSettlementSummary(20000, 25000, 0);
  assert.equal(overDeducted.isValid, false);
});

test('computeCashboxStatement aggregates opening, vouchers, transfers, invoice paidAmount, loans, and settlements', () => {
  const cashbox: Cashbox = {
    id: 'cb_1',
    name: 'الصندوق الرئيسي',
    kind: 'cashbox',
    currencyCode: 'YER',
    openingBalance: 100000,
    orgId: 'farmer_trust_main',
    createdBy: 'test_uid',
  };
  const vouchers: Voucher[] = [
    {
      id: 'v1',
      batchId: 'b1',
      voucherNo: 'RV-1',
      type: 'receipt',
      date: '2026-03-15', // before period -> affects periodOpeningBalance
      cashboxId: 'cb_1',
      partyType: 'customer',
      partyId: 'c_1',
      partyName: 'عميل 1',
      amount: 25000,
      currencyCode: 'YER',
      exchangeRate: 1,
      notes: 'تحصيل سابق',
      isPosted: true,
      status: 'posted',
      orgId: 'farmer_trust_main',
      createdBy: 'test_uid',
    },
    {
      id: 'v2',
      batchId: 'b2',
      voucherNo: 'TR-OUT-1',
      type: 'payment',
      date: '2026-04-05',
      cashboxId: 'cb_1',
      partyType: 'account',
      partyId: 'acc_1101',
      partyName: 'الصندوق الاحتياطي',
      invoiceRef: 'TRANSFER',
      amount: 10000,
      currencyCode: 'YER',
      exchangeRate: 1,
      notes: 'تحويل داخلي',
      isPosted: true,
      status: 'posted',
      orgId: 'farmer_trust_main',
      createdBy: 'test_uid',
    },
    {
      id: 'v3',
      batchId: 'b3',
      voucherNo: 'PV-REV',
      type: 'payment',
      date: '2026-04-08',
      cashboxId: 'cb_1',
      partyType: 'supplier',
      partyId: 'f_1',
      partyName: 'مزارع',
      amount: 99999,
      currencyCode: 'YER',
      exchangeRate: 1,
      notes: 'سند معكوس مستبعد',
      isPosted: false,
      status: 'reversed',
      orgId: 'farmer_trust_main',
      createdBy: 'test_uid',
    },
  ];
  const inv = baseInvoice({ date: '2026-04-10', cashboxId: 'cb_1', paidAmount: 20000 });

  const stmt = computeCashboxStatement({
    cashbox,
    vouchers,
    invoices: [inv],
    loans: [
      {
        id: 'ln1',
        loanNo: 'LN-1',
        date: '2026-04-12',
        kind: 'cash',
        farmerName: 'مزارع اختبار',
        amount: 15000,
        exchangeRate: 1,
        cashboxId: 'cb_1',
        status: 'posted',
        isPosted: true,
        repayments: [{ id: 'r1', date: '2026-04-18', amount: 5000, method: 'cash', refNo: 'REP-1', notes: '' }],
      },
    ],
    settlements: [
      {
        id: 'st1',
        settlementNo: 'STL-1',
        date: '2026-04-20',
        farmerName: 'مزارع اختبار',
        paidNow: 12000,
        exchangeRate: 1,
        cashboxId: 'cb_1',
        status: 'posted',
        isPosted: true,
      },
    ],
    fromDate: '2026-04-01',
    toDate: '2026-04-30',
  });

  // periodOpening = 100000 + 25000 = 125000
  assert.equal(stmt.periodOpeningBalance, 125000);
  // In period: +5000 (loan repayment), Out: 10000 (transfer) + 20000 (invoice paidAmount) + 15000 (loan) + 12000 (settlement) = 57000
  assert.equal(stmt.totalIn, 5000);
  assert.equal(stmt.totalOut, 57000);
  assert.equal(stmt.closingBalance, 73000);
  assert.equal(stmt.allTimeClosing, 73000);
  assert.equal(stmt.rows.length, 5);
});

test('tafqeet formats Arabic monetary amounts properly', () => {
  assert.equal(tafqeet(0, 'ريال', 'فلس'), 'فقط صفر ريال لا غير');
  const txt = tafqeet(125000, 'ريال', 'فلس');
  assert.ok(txt.includes('مائة وخمسة وعشرون ألف ريال'));
  assert.ok(txt.endsWith('لا غير'));
});

test('generateUuid and generateId produce valid unique RFC 4122 v4 UUIDs', () => {
  const u1 = generateUuid();
  const u2 = generateId('inv');
  assert.equal(isValidUuid(u1), true);
  assert.equal(isValidUuid(u2), true);
  assert.notEqual(u1, u2);
  assert.equal(isValidUuid('not-a-uuid'), false);
});

test('roundDecimal and toDecimal maintain exact decimal precision', () => {
  assert.equal(roundDecimal(10.005, 2), 10.01);
  assert.equal(roundDecimal(123.4567, 3), 123.457);
  assert.equal(toDecimal('450.789', 2), 450.79);
  assert.equal(toDecimal(undefined, 2), 0);
  assert.equal(toDecimal(Number.NaN, 2), 0);
});

test('calculateJournalBalance balances mixed line-level currencies using per-line exchange rates', () => {
  // 100 USD @ 530 = 53,000 base debit; 50 SAR @ 140 = 7,000 base credit + 46,000 YER @ 1 = 46,000 base credit
  const mixedLines: JournalEntryLine[] = [
    { id: 'l1', accountId: 'a1', accountCode: '1101', accountName: 'صندوق دولار', currencyCode: 'USD', exchangeRate: 530, debit: 100, credit: 0, description: 'قبض دولار' },
    { id: 'l2', accountId: 'a2', accountCode: '1102', accountName: 'صندوق سعودي', currencyCode: 'SAR', exchangeRate: 140, debit: 0, credit: 50, description: 'صرف سعودي' },
    { id: 'l3', accountId: 'a3', accountCode: '2101', accountName: 'أمانات مزارعين', currencyCode: 'YER', exchangeRate: 1, debit: 0, credit: 46000, description: 'توريد محلي' },
  ];
  const bal = calculateJournalBalance(mixedLines, 1);
  assert.equal(bal.totalDebit, 53000);
  assert.equal(bal.totalCredit, 53000);
  assert.equal(bal.diff, 0);
  assert.equal(bal.isBalanced, true);
});

test('resolveSystemSettings uses safe defaults and applies company overrides', () => {
  assert.deepEqual(resolveSystemSettings(null), DEFAULT_SYSTEM_SETTINGS);
  assert.deepEqual(resolveSystemSettings({}), DEFAULT_SYSTEM_SETTINGS);

  const custom = resolveSystemSettings({
    enableInvoiceFees: true,
    defaultInvoiceFee: 175.5,
    showInvoiceLineDate: false,
    postWithdrawalsAsLumpSum: true,
    showCollectorsInCashboxes: true,
    mainCashboxAccountId: 'acc_cb_custom',
    cashShortageAccountId: 'acc_short',
    cashSurplusAccountId: 'acc_surplus',
  });
  assert.equal(custom.enableInvoiceFees, true);
  assert.equal(custom.defaultInvoiceFee, 175.5);
  assert.equal(custom.showInvoiceLineDate, false);
  assert.equal(custom.postWithdrawalsAsLumpSum, true);
  assert.equal(custom.showCollectorsInCashboxes, true);
  assert.equal(custom.mainCashboxAccountId, 'acc_cb_custom');
  assert.equal(custom.cashShortageAccountId, 'acc_short');
  assert.equal(custom.cashSurplusAccountId, 'acc_surplus');
  assert.equal(custom.invoiceExpenseRules.length, 5);
});

test('resolveInvoiceLineFee enforces settings, customer, item, and custom feeAmount rules', () => {
  const settingsOn = { ...DEFAULT_SYSTEM_SETTINGS, enableInvoiceFees: true, defaultInvoiceFee: 100, showInvoiceLineDate: true };
  const settingsOff = { ...DEFAULT_SYSTEM_SETTINGS, enableInvoiceFees: false, defaultInvoiceFee: 100, showInvoiceLineDate: true };

  // Global setting disabled -> disabled and 0 even when both party and item are subject to fees
  assert.deepEqual(
    resolveInvoiceLineFee({
      settings: settingsOff,
      buyer: { isSubjectToFees: true, feeAmount: 250 },
      item: { isSubjectToFees: true },
    }),
    { enabled: false, amount: 0 }
  );

  // Customer exempt -> disabled and 0
  assert.deepEqual(
    resolveInvoiceLineFee({
      settings: settingsOn,
      buyer: { isSubjectToFees: false, feeAmount: 250 },
      item: { isSubjectToFees: true },
    }),
    { enabled: false, amount: 0 }
  );

  // Item exempt -> disabled and 0
  assert.deepEqual(
    resolveInvoiceLineFee({
      settings: settingsOn,
      buyer: { isSubjectToFees: true, feeAmount: 250 },
      item: { isSubjectToFees: false },
    }),
    { enabled: false, amount: 0 }
  );

  // Both subject, no custom feeAmount -> uses defaultInvoiceFee (100)
  assert.deepEqual(
    resolveInvoiceLineFee({
      settings: settingsOn,
      buyer: { isSubjectToFees: true, feeAmount: null },
      item: { isSubjectToFees: true },
    }),
    { enabled: true, amount: 100 }
  );

  // Both subject (including supplier-as-customer), custom feeAmount -> uses buyer feeAmount (even 0)
  assert.deepEqual(
    resolveInvoiceLineFee({
      settings: settingsOn,
      buyer: { isSubjectToFees: true, feeAmount: 250 },
      item: { isSubjectToFees: true },
    }),
    { enabled: true, amount: 250 }
  );

  assert.deepEqual(
    resolveInvoiceLineFee({
      settings: settingsOn,
      buyer: { isSubjectToFees: true, feeAmount: 0 },
      item: { isSubjectToFees: true },
    }),
    { enabled: true, amount: 0 }
  );
});

test('calculateInvoiceTotalDeductions sums commission and all 5 expenses without double-subtracting netPayable', () => {
  const inv = baseInvoice({
    discounts: 0,
    expenses: { bags: 1000, worker: 500, gate: 300, cash: 200, guard: 500 },
  });
  const totals = calculateInvoiceTotals(inv);
  // appliedCommission = 5000, totalExpenses = 2500
  assert.equal(calculateInvoiceTotalDeductions(inv), 7500);
  // netPayable = 100000 - (5000 + 2500) - 0 = 92500 (no double subtraction)
  assert.equal(totals.netPayable, 92500);
});

test('calculateBrokerSummary excludes draft, reversed, and deleted invoices and vouchers', () => {
  const broker = {
    id: 'brk_1',
    code: 'B-01',
    name: 'خالد محمد',
    role: 'دلال / مندوب' as const,
    phone: '777000111',
    commissionShare: 20,
    openingBalance: 1000,
    orgId: 'farmer_trust_main',
    createdBy: 'test_uid',
  };
  const postedInv = baseInvoice({ id: 'inv_p', status: 'posted', isPosted: true });
  const draftInv = baseInvoice({ id: 'inv_d', status: 'draft', isPosted: false });
  const reversedInv = baseInvoice({ id: 'inv_r', status: 'reversed', isPosted: true });
  const deletedInv = baseInvoice({ id: 'inv_del', status: 'posted', isPosted: true, deletedAt: '2026-04-12T00:00:00Z' });

  const postedReceipt: Voucher = {
    id: 'v_ok',
    batchId: 'b_ok',
    voucherNo: 'RV-10',
    type: 'receipt',
    date: '2026-04-11',
    cashboxId: 'cb_1',
    partyType: 'broker',
    partyId: 'brk_1',
    partyName: 'خالد محمد',
    amount: 5000,
    currencyCode: 'YER',
    exchangeRate: 1,
    notes: 'توريد',
    isPosted: true,
    status: 'posted',
    orgId: 'farmer_trust_main',
    createdBy: 'test_uid',
  };
  const draftReceipt: Voucher = {
    ...postedReceipt,
    id: 'v_draft',
    isPosted: false,
    status: 'draft',
    amount: 99999,
  };
  const reversedReceipt: Voucher = {
    ...postedReceipt,
    id: 'v_rev',
    isPosted: false,
    status: 'reversed',
    amount: 88888,
  };

  const summary = calculateBrokerSummary(
    broker,
    [postedInv, draftInv, reversedInv, deletedInv],
    [postedReceipt, draftReceipt, reversedReceipt]
  );
  assert.equal(summary.cashSalesDebit, 50000);
  assert.equal(summary.receiptVouchers, 5000);
  // balance = 1000 + 50000 - 1500 - 20000 - 400 - 5000 = 24100
  assert.equal(summary.balance, 24100);
});

test('computeGeneralLedgerStatement rolls forward prior opening balance and applies multi-currency rates', () => {
  const cashAccount: ChartAccount = {
    id: 'acc_cash',
    code: '1101',
    name: 'الصندوق الرئيسي',
    parentId: null,
    groupId: 'grp_1',
    category: 'أصول',
    nature: 'مدين',
    isGroup: false,
    isSystem: true,
    linkedEntity: 'cashbox',
    openingBalance: 10000,
    orgId: 'farmer_trust_main',
    createdBy: 'test_uid',
  };

  const journals: JournalEntry[] = [
    {
      id: 'je_prior',
      entryNo: 'JV-01',
      date: '2026-03-20',
      type: 'daily',
      currencyCode: 'YER',
      exchangeRate: 1,
      reference: '',
      sourceType: 'manual',
      description: 'قيد سابق للفترة',
      isPosted: true,
      status: 'posted',
      orgId: 'farmer_trust_main',
      createdBy: 'test_uid',
      lines: [
        {
          id: 'l_p1',
          accountId: 'acc_cash',
          accountCode: '1101',
          accountName: 'الصندوق الرئيسي',
          currencyCode: 'YER',
          exchangeRate: 1,
          debit: 5000,
          credit: 0,
          description: 'إيداع سابق',
        },
      ],
    },
    {
      id: 'je_in_period_fx',
      entryNo: 'JV-02',
      date: '2026-04-05',
      type: 'daily',
      currencyCode: 'SAR',
      exchangeRate: 140,
      reference: '',
      sourceType: 'manual',
      description: 'قبض بالريال السعودي',
      isPosted: true,
      status: 'posted',
      orgId: 'farmer_trust_main',
      createdBy: 'test_uid',
      lines: [
        {
          id: 'l_in1',
          accountId: 'acc_cash',
          accountCode: '1101',
          accountName: 'الصندوق الرئيسي',
          currencyCode: 'SAR',
          exchangeRate: 140,
          debit: 100, // 14,000 YER base
          credit: 0,
          description: 'تحصيل 100 سعودي',
        },
      ],
    },
    {
      id: 'je_draft',
      entryNo: 'JV-03',
      date: '2026-04-06',
      type: 'daily',
      currencyCode: 'YER',
      exchangeRate: 1,
      reference: '',
      sourceType: 'manual',
      description: 'قيد مسودة مستبعد',
      isPosted: false,
      status: 'draft',
      orgId: 'farmer_trust_main',
      createdBy: 'test_uid',
      lines: [
        {
          id: 'l_d1',
          accountId: 'acc_cash',
          accountCode: '1101',
          accountName: 'الصندوق الرئيسي',
          currencyCode: 'YER',
          exchangeRate: 1,
          debit: 77777,
          credit: 0,
          description: 'مسودة',
        },
      ],
    },
  ];

  const stmt = computeGeneralLedgerStatement({
    account: cashAccount,
    journalEntries: journals,
    fromDate: '2026-04-01',
    toDate: '2026-04-30',
  });

  // 10,000 initial + 5,000 prior = 15,000 periodOpening
  assert.equal(stmt.periodOpening, 15000);
  assert.equal(stmt.rows.length, 1);
  assert.equal(stmt.rows[0].debit, 14000);
  assert.equal(stmt.closing, 29000);
});

test('computeTrialBalance rolls forward prior balances and maintains debit/credit equilibrium', () => {
  const accounts: ChartAccount[] = [
    {
      id: 'a_cash',
      code: '1101',
      name: 'الصندوق',
      parentId: null,
      groupId: 'g1',
      category: 'أصول',
      nature: 'مدين',
      isGroup: false,
      isSystem: true,
      linkedEntity: 'cashbox',
      openingBalance: 10000,
      orgId: 'farmer_trust_main',
      createdBy: 'test_uid',
    },
    {
      id: 'a_cap',
      code: '3101',
      name: 'رأس المال',
      parentId: null,
      groupId: 'g3',
      category: 'حقوق ملكية',
      nature: 'دائن',
      isGroup: false,
      isSystem: true,
      linkedEntity: 'none',
      openingBalance: 10000,
      orgId: 'farmer_trust_main',
      createdBy: 'test_uid',
    },
    {
      id: 'a_rev',
      code: '4101',
      name: 'إيراد عمولة',
      parentId: null,
      groupId: 'g4',
      category: 'إيرادات',
      nature: 'دائن',
      isGroup: false,
      isSystem: true,
      linkedEntity: 'commission',
      openingBalance: 0,
      orgId: 'farmer_trust_main',
      createdBy: 'test_uid',
    },
  ];

  const journals: JournalEntry[] = [
    {
      id: 'j1',
      entryNo: 'JV-101',
      date: '2026-03-10',
      type: 'daily',
      currencyCode: 'YER',
      exchangeRate: 1,
      reference: '',
      sourceType: 'manual',
      description: 'عمولة قبل الفترة',
      isPosted: true,
      status: 'posted',
      orgId: 'farmer_trust_main',
      createdBy: 'test_uid',
      lines: [
        { id: '1', accountId: 'a_cash', accountCode: '1101', accountName: 'الصندوق', currencyCode: 'YER', exchangeRate: 1, debit: 2000, credit: 0, description: '' },
        { id: '2', accountId: 'a_rev', accountCode: '4101', accountName: 'إيراد عمولة', currencyCode: 'YER', exchangeRate: 1, debit: 0, credit: 2000, description: '' },
      ],
    },
    {
      id: 'j2',
      entryNo: 'JV-102',
      date: '2026-04-15',
      type: 'daily',
      currencyCode: 'SAR',
      exchangeRate: 140,
      reference: '',
      sourceType: 'manual',
      description: 'عمولة خلال الفترة بالريال السعودي',
      isPosted: true,
      status: 'posted',
      orgId: 'farmer_trust_main',
      createdBy: 'test_uid',
      lines: [
        { id: '3', accountId: 'a_cash', accountCode: '1101', accountName: 'الصندوق', currencyCode: 'SAR', exchangeRate: 140, debit: 10, credit: 0, description: '' },
        { id: '4', accountId: 'a_rev', accountCode: '4101', accountName: 'إيراد عمولة', currencyCode: 'SAR', exchangeRate: 140, debit: 0, credit: 10, description: '' },
      ],
    },
  ];

  const tb = computeTrialBalance({
    chartAccounts: accounts,
    journalEntries: journals,
    fromDate: '2026-04-01',
    toDate: '2026-04-30',
  });

  const cashRow = tb.find((r) => r.acc.id === 'a_cash')!;
  const revRow = tb.find((r) => r.acc.id === 'a_rev')!;
  assert.equal(cashRow.openDeb, 12000);
  assert.equal(cashRow.debitPeriod, 1400);
  assert.equal(cashRow.endingDebit, 13400);
  assert.equal(revRow.openCred, 2000);
  assert.equal(revRow.creditPeriod, 1400);
  assert.equal(revRow.endingCredit, 3400);

  const totalEndingDebit = tb.reduce((s, r) => s + r.endingDebit, 0);
  const totalEndingCredit = tb.reduce((s, r) => s + r.endingCredit, 0);
  assert.equal(totalEndingDebit, totalEndingCredit);
});

test('generateUniqueDocCode returns formatted unique prefix-stamped identifiers', () => {
  const c1 = generateUniqueDocCode('INV');
  const c2 = generateUniqueDocCode('INV');
  assert.match(c1, /^INV-\d{6}-[A-F0-9]{6}$/);
  assert.match(c2, /^INV-\d{6}-[A-F0-9]{6}$/);
  assert.notEqual(c1, c2);
});

test('invoice expense rules normalize, label, and compute manual, percent, per-unit, and tiered amounts', () => {
  const rules = normalizeInvoiceExpenseRules([
    { key: 'bags', label: 'تكلفة الأكياس', mode: 'fixed_per_unit', value: 150 },
    { key: 'worker', label: 'أجور العمال', mode: 'percent_of_sales', value: 2.5 },
    {
      key: 'gate',
      label: 'رسوم البوابة',
      mode: 'tiered',
      tierBasis: 'qty',
      tiers: [
        { upTo: 50, amount: 1500 },
        { upTo: 10, amount: 500 },
      ],
    },
    {
      key: 'guard',
      label: 'حراسة السوق',
      mode: 'tiered',
      tierBasis: 'sales',
      tiers: [
        { upTo: 50000, amount: 1000 },
        { upTo: 200000, amount: 2500 },
      ],
    },
  ]);

  assert.equal(rules.length, 5);
  assert.equal(getInvoiceExpenseLabel(rules, 'bags'), 'تكلفة الأكياس');
  assert.equal(getInvoiceExpenseLabel(DEFAULT_INVOICE_EXPENSE_RULES, 'cash'), 'نقد');

  // manual returns 0 directly
  assert.equal(computeInvoiceExpenseRuleAmount(rules.find((r) => r.key === 'cash')!, 100000, 20), 0);
  // fixed_per_unit: 20 * 150 = 3000
  assert.equal(computeInvoiceExpenseRuleAmount(rules.find((r) => r.key === 'bags')!, 100000, 20), 3000);
  // percent_of_sales: 2.5% of 100000 = 2500
  assert.equal(computeInvoiceExpenseRuleAmount(rules.find((r) => r.key === 'worker')!, 100000, 20), 2500);
  // tiered by qty: sorted tiers [10->500, 50->1500]; qty=20 matches 50->1500
  assert.equal(computeInvoiceExpenseRuleAmount(rules.find((r) => r.key === 'gate')!, 100000, 20), 1500);
  // tiered by sales: sales=100000 matches 200000->2500; exceeds all tiers -> last tier
  assert.equal(computeInvoiceExpenseRuleAmount(rules.find((r) => r.key === 'guard')!, 100000, 20), 2500);
  assert.equal(computeInvoiceExpenseRuleAmount(rules.find((r) => r.key === 'guard')!, 500000, 20), 2500);

  const computed = computeInvoiceExpensesFromRules(
    rules,
    { bags: 99, worker: 99, gate: 99, cash: 400, guard: 99 },
    100000,
    20
  );
  assert.deepEqual(computed, {
    bags: 3000,
    worker: 2500,
    gate: 1500,
    cash: 400, // manual field preserves user entry
    guard: 2500,
  });
});

test('collector cashbox helpers include collectors only when enabled and extract broker ids', () => {
  const cashboxes: Cashbox[] = [
    {
      id: 'cb_main',
      name: 'الصندوق الرئيسي',
      kind: 'cashbox',
      currencyCode: 'YER',
      openingBalance: 0,
      chartAccountId: 'acc_1101',
      orgId: 'farmer_trust_main',
      createdBy: 'u1',
    },
  ];
  const brokers: BrokerEmployee[] = [
    {
      id: 'b_broker',
      code: 'B-1',
      name: 'خالد الدلال',
      role: 'دلال / مندوب',
      phone: '+967770000001',
      commissionShare: 10,
      openingBalance: 0,
      orgId: 'farmer_trust_main',
      createdBy: 'u1',
    },
    {
      id: 'b_collector',
      code: 'C-1',
      name: 'سالم المتحصل',
      role: 'متحصل',
      phone: '+967770000002',
      commissionShare: 0,
      openingBalance: 0,
      orgId: 'farmer_trust_main',
      createdBy: 'u1',
    },
  ];

  const colId = makeCollectorCashboxId('b_collector');
  assert.equal(isCollectorCashboxId(colId), true);
  assert.equal(isCollectorCashboxId('cb_main'), false);
  assert.equal(extractCollectorBrokerId(colId), 'b_collector');
  assert.equal(extractCollectorBrokerId('cb_main'), '');

  const withoutCollectors = buildCashboxOrCollectorOptions({
    cashboxes,
    brokers,
    showCollectorsInCashboxes: false,
  });
  assert.equal(withoutCollectors.length, 1);

  const withCollectors = buildCashboxOrCollectorOptions({
    cashboxes,
    brokers,
    showCollectorsInCashboxes: true,
    defaultCurrencyCode: 'SAR',
  });
  assert.equal(withCollectors.length, 2);
  assert.equal(withCollectors[1].id, colId);
  assert.equal(withCollectors[1].kind, 'collector');
  assert.equal(withCollectors[1].currencyCode, 'SAR');
  assert.equal(withCollectors[1].brokerId, 'b_collector');
});

test('international phone normalization and validation enforce E.164 rules', () => {
  assert.equal(normalizeInternationalPhone('00967 777-123 456'), '+967777123456');
  assert.equal(isValidInternationalPhone('+967777123456'), true);
  assert.equal(isValidInternationalPhone('00966501234567'), true);
  assert.equal(isValidInternationalPhone('777123456'), false);
  assert.equal(isValidInternationalPhone('+0123456'), false);
  assert.equal(isValidInternationalPhone('+123'), false);
});

test('general ledger and trial balance support currencyCodes and accountGroupIds filtering', () => {
  const accounts: ChartAccount[] = [
    {
      id: 'a_cash',
      code: '1101',
      name: 'الصندوق',
      parentId: null,
      groupId: 'g_assets',
      category: 'أصول',
      nature: 'مدين',
      isGroup: false,
      isSystem: true,
      linkedEntity: 'cashbox',
      openingBalance: 5000,
      orgId: 'farmer_trust_main',
      createdBy: 'u1',
    },
    {
      id: 'a_rev',
      code: '4101',
      name: 'إيراد عمولة',
      parentId: null,
      groupId: 'g_rev',
      category: 'إيرادات',
      nature: 'دائن',
      isGroup: false,
      isSystem: true,
      linkedEntity: 'commission',
      openingBalance: 0,
      orgId: 'farmer_trust_main',
      createdBy: 'u1',
    },
  ];
  const journals: JournalEntry[] = [
    {
      id: 'j_yer',
      entryNo: 'JV-1',
      date: '2026-04-05',
      type: 'daily',
      currencyCode: 'YER',
      exchangeRate: 1,
      reference: '',
      sourceType: 'manual',
      description: 'يمني',
      isPosted: true,
      status: 'posted',
      orgId: 'farmer_trust_main',
      createdBy: 'u1',
      lines: [
        { id: '1', accountId: 'a_cash', accountCode: '1101', accountName: 'الصندوق', currencyCode: 'YER', exchangeRate: 1, debit: 1000, credit: 0, description: '' },
        { id: '2', accountId: 'a_rev', accountCode: '4101', accountName: 'إيراد عمولة', currencyCode: 'YER', exchangeRate: 1, debit: 0, credit: 1000, description: '' },
      ],
    },
    {
      id: 'j_sar',
      entryNo: 'JV-2',
      date: '2026-04-06',
      type: 'daily',
      currencyCode: 'SAR',
      exchangeRate: 140,
      reference: '',
      sourceType: 'manual',
      description: 'سعودي',
      isPosted: true,
      status: 'posted',
      orgId: 'farmer_trust_main',
      createdBy: 'u1',
      lines: [
        { id: '3', accountId: 'a_cash', accountCode: '1101', accountName: 'الصندوق', currencyCode: 'SAR', exchangeRate: 140, debit: 10, credit: 0, description: '' },
        { id: '4', accountId: 'a_rev', accountCode: '4101', accountName: 'إيراد عمولة', currencyCode: 'SAR', exchangeRate: 140, debit: 0, credit: 10, description: '' },
      ],
    },
  ];

  const sarLedger = computeGeneralLedgerStatement({
    account: accounts[0],
    journalEntries: journals,
    fromDate: '2026-04-01',
    toDate: '2026-04-30',
    currencyCodes: ['SAR'],
  });
  assert.equal(sarLedger.periodOpening, 0);
  assert.equal(sarLedger.rows.length, 1);
  assert.equal(sarLedger.rows[0].refNo, 'JV-2');
  assert.equal(sarLedger.closing, 1400);

  const tbGroupFiltered = computeTrialBalance({
    chartAccounts: accounts,
    journalEntries: journals,
    fromDate: '2026-04-01',
    toDate: '2026-04-30',
    currencyCodes: ['YER'],
    accountGroupIds: ['g_rev'],
  });
  assert.equal(tbGroupFiltered.length, 1);
  assert.equal(tbGroupFiltered[0].acc.id, 'a_rev');
  assert.equal(tbGroupFiltered[0].endingCredit, 1000);
});

test('resolveSystemSettings resolves allowEditInvoiceFees, enterKeyNavigation, autoPostEntries, and backupSchedule', () => {
  assert.equal(DEFAULT_SYSTEM_SETTINGS.allowEditInvoiceFees, false);
  assert.equal(DEFAULT_SYSTEM_SETTINGS.enterKeyNavigation, false);
  assert.equal(DEFAULT_SYSTEM_SETTINGS.autoPostEntries, false);
  assert.deepEqual(DEFAULT_SYSTEM_SETTINGS.backupSchedule, DEFAULT_BACKUP_SCHEDULE);

  const custom = resolveSystemSettings({
    allowEditInvoiceFees: true,
    enterKeyNavigation: true,
    autoPostEntries: true,
    backupSchedule: {
      enabled: true,
      frequency: 'hourly',
      intervalHours: 6,
      timeOfDay: '02:30',
      retentionCount: 15,
      encrypt: false,
      lastRunAt: null,
      nextRunAt: null,
    },
  });
  assert.equal(custom.allowEditInvoiceFees, true);
  assert.equal(custom.enterKeyNavigation, true);
  assert.equal(custom.autoPostEntries, true);
  assert.equal(custom.backupSchedule?.enabled, true);
  assert.equal(custom.backupSchedule?.frequency, 'hourly');
  assert.equal(custom.backupSchedule?.intervalHours, 6);
  assert.equal(custom.backupSchedule?.retentionCount, 15);
  assert.equal(custom.backupSchedule?.encrypt, false);
});

test('scheduled backup helpers normalize config, compute nextRunAt, and determine due status', () => {
  const norm = normalizeBackupSchedule({ frequency: 'invalid', intervalHours: 999, retentionCount: 0, timeOfDay: 'bad' });
  assert.equal(norm.frequency, 'daily');
  assert.equal(norm.intervalHours, 168);
  assert.equal(norm.retentionCount, 1);
  assert.equal(norm.timeOfDay, '23:00');

  const disabled = { ...DEFAULT_BACKUP_SCHEDULE, enabled: false };
  assert.equal(computeNextBackupRunAt(disabled, new Date('2026-04-10T10:00:00.000Z')), null);
  assert.equal(shouldRunScheduledBackup(disabled, new Date('2026-04-10T10:00:00.000Z')), false);

  const hourly = { ...DEFAULT_BACKUP_SCHEDULE, enabled: true, frequency: 'hourly' as const, intervalHours: 4 };
  assert.equal(
    computeNextBackupRunAt(hourly, new Date('2026-04-10T10:00:00.000Z')),
    '2026-04-10T14:00:00.000Z'
  );
  assert.equal(
    shouldRunScheduledBackup({ ...hourly, nextRunAt: '2026-04-10T09:59:00.000Z' }, new Date('2026-04-10T10:00:00.000Z')),
    true
  );
  assert.equal(
    shouldRunScheduledBackup({ ...hourly, nextRunAt: '2026-04-10T12:00:00.000Z' }, new Date('2026-04-10T10:00:00.000Z')),
    false
  );
});

test('computeCashSaleNormalizedPaidAmount enforces full payment for نقد while keeping آجل/مختلط editable', () => {
  assert.equal(computeCashSaleNormalizedPaidAmount('نقد', 91000, 20000), 91000);
  assert.equal(computeCashSaleNormalizedPaidAmount('نقد', -500, 100), 0);
  assert.equal(computeCashSaleNormalizedPaidAmount('آجل', 91000, 20000), 20000);
  assert.equal(computeCashSaleNormalizedPaidAmount('مختلط', 91000, 35000), 35000);
});

test('shiftIsoDateDays and computePartyLastMovementWindow compute (lastMovement - 10 days) .. today', () => {
  assert.equal(shiftIsoDateDays('2026-04-15', -10), '2026-04-05');
  assert.equal(shiftIsoDateDays('2026-03-05', -10), '2026-02-23');
  assert.equal(shiftIsoDateDays('invalid', -10), '');

  const win = computePartyLastMovementWindow(['2026-03-01', '2026-04-12', '2026-03-28'], '2026-04-20');
  assert.equal(win.lastMovementDate, '2026-04-12');
  assert.equal(win.fromDate, '2026-04-02');
  assert.equal(win.toDate, '2026-04-20');

  const emptyWin = computePartyLastMovementWindow([], '2026-04-20');
  assert.equal(emptyWin.lastMovementDate, null);
  assert.equal(emptyWin.fromDate, '2026-04-10');
  assert.equal(emptyWin.toDate, '2026-04-20');
});

test('nextSortState and sortTableRows cycle asc -> desc -> null and preserve stable ordering', () => {
  let s = nextSortState(null, 'amount');
  assert.deepEqual(s, { key: 'amount', direction: 'asc' });
  s = nextSortState(s, 'amount');
  assert.deepEqual(s, { key: 'amount', direction: 'desc' });
  s = nextSortState(s, 'amount');
  assert.equal(s, null);

  const sample = [
    { name: 'باسم', amount: 300 },
    { name: 'أحمد', amount: 100 },
    { name: 'جابر', amount: 200 },
  ];
  const ascNum = sortTableRows(sample, { key: 'amount', direction: 'asc' }, { amount: (r) => r.amount });
  assert.deepEqual(ascNum.map((r) => r.amount), [100, 200, 300]);

  const descNum = sortTableRows(sample, { key: 'amount', direction: 'desc' }, { amount: (r) => r.amount });
  assert.deepEqual(descNum.map((r) => r.amount), [300, 200, 100]);

  const ascName = sortTableRows(sample, { key: 'name', direction: 'asc' }, { name: (r) => r.name });
  assert.deepEqual(ascName.map((r) => r.name), ['أحمد', 'باسم', 'جابر']);
});

test('report calculators (currencies, fees, customer sales/invoices, supplier invoices) compute posted totals and respect filters', () => {
  const currencies: Currency[] = [
    { id: 'cur_yer', code: 'YER', name: 'ريال يمني', symbol: 'ر.ي', fractionName: 'فلس', exchangeRate: 1, isDefault: true, isActive: true, orgId: 'farmer_trust_main', createdBy: 'u1' },
    { id: 'cur_sar', code: 'SAR', name: 'ريال سعودي', symbol: 'ر.س', fractionName: 'هللة', exchangeRate: 140, isDefault: false, isActive: true, orgId: 'farmer_trust_main', createdBy: 'u1' },
  ];
  const supplierGroups: SupplierGroup[] = [
    { id: 'sg_1', code: 'SG-1', name: 'مزارعو التهامة', defaultCommissionRate: 5, region: 'تهامة', notes: '', isActive: true, orgId: 'farmer_trust_main', createdBy: 'u1' },
  ];
  const customerGroups: CustomerGroup[] = [
    { id: 'cg_1', code: 'CG-1', name: 'تجار الجملة', defaultCreditLimit: 500000, defaultDiscountRate: 0, notes: '', isActive: true, orgId: 'farmer_trust_main', createdBy: 'u1' },
  ];
  const farmers: FarmerSupplier[] = [
    {
      id: 'f_1',
      code: 'F-01',
      externalRef: 'EXT-F-01',
      name: 'مزارع اختبار',
      phone: '+967770000001',
      region: 'الحديدة',
      groupId: 'sg_1',
      openingBalance: 0,
      commissionRate: 5,
      isSubjectToFees: false,
      feeAmount: null,
      orgId: 'farmer_trust_main',
      createdBy: 'u1',
    },
  ];
  const customers: CreditCustomer[] = [
    {
      id: 'c_1',
      code: 'C-01',
      name: 'سوبرماركت',
      phone: '+967770000002',
      groupId: 'cg_1',
      creditLimit: 500000,
      openingBalance: 2000,
      isSubjectToFees: true,
      feeAmount: 400,
      orgId: 'farmer_trust_main',
      createdBy: 'u1',
    },
  ];

  const postedYerInv = baseInvoice({ id: 'inv_yer', refNo: 'INV-1', date: '2026-04-10', isPosted: true, status: 'posted' });
  const postedSarInv = baseInvoice({
    id: 'inv_sar',
    refNo: 'INV-2',
    date: '2026-04-12',
    currencyCode: 'SAR',
    exchangeRate: 140,
    expenses: { bags: 10, worker: 0, gate: 0, cash: 0, guard: 0 },
    discounts: 0,
    paidAmount: 100,
    cashLines: [],
    creditLines: [
      {
        id: 'cr_sar',
        item: 'طماطم بلدي',
        customerId: 'c_1',
        customerName: 'سوبرماركت',
        qty: 2,
        price: 100, // 200 SAR -> 28,000 base
        fees: 5, // 5 SAR -> 700 base
        currencyCode: 'SAR',
        exchangeRate: 140,
        date: '2026-04-12',
        sortOrder: 0,
      },
    ],
  });
  const draftInv = baseInvoice({ id: 'inv_draft', refNo: 'INV-D', date: '2026-04-13', isPosted: false, status: 'draft' });
  const vouchers: Voucher[] = [
    {
      id: 'v_cust',
      batchId: 'b_cust',
      voucherNo: 'RV-90',
      type: 'receipt',
      date: '2026-04-14',
      cashboxId: 'cb_1',
      partyType: 'customer',
      partyId: 'c_1',
      partyName: 'سوبرماركت',
      amount: 10000,
      currencyCode: 'YER',
      exchangeRate: 1,
      notes: 'سداد عميل',
      isPosted: true,
      status: 'posted',
      orgId: 'farmer_trust_main',
      createdBy: 'u1',
    },
  ];
  const loans: FarmerLoan[] = [];
  const settlements: FarmerSettlement[] = [];
  const journals: JournalEntry[] = [];

  // 1. Currencies report
  const curRep = computeCurrenciesReport({
    currencies,
    invoices: [postedYerInv, postedSarInv, draftInv],
    vouchers,
    loans,
    settlements,
    journalEntries: journals,
    fromDate: '2026-04-01',
    toDate: '2026-04-30',
  });
  assert.equal(curRep.length, 2);
  const sarRow = curRep.find((r) => r.code === 'SAR')!;
  assert.equal(sarRow.invoiceCount, 1);
  assert.equal(sarRow.invoiceTotalNative, 200);
  assert.equal(sarRow.invoiceTotalBase, 28000);

  // 2. Fees report (excludes draft)
  const feesAll = computeFeesReport({ invoices: [postedYerInv, postedSarInv, draftInv] });
  assert.equal(feesAll.length, 2);
  const feesSarOnly = computeFeesReport({ invoices: [postedYerInv, postedSarInv, draftInv], currencyCodes: ['SAR'] });
  assert.equal(feesSarOnly.length, 1);
  assert.equal(feesSarOnly[0].feeNative, 5);
  assert.equal(feesSarOnly[0].feeBase, 700);

  // 3. Customer sales summary
  const custSum = computeCustomerSalesSummaryReport({
    customers,
    customerGroups,
    invoices: [postedYerInv, postedSarInv, draftInv],
    vouchers,
  });
  assert.equal(custSum.length, 1);
  // Credit sales: YER 50,000 + SAR 28,000 = 78,000; fees: 400 + 700 = 1,100; totalDebit = 79,100; receipts = 10,000; opening = 2,000 => 71,100
  assert.equal(custSum[0].invoiceCount, 2);
  assert.equal(custSum[0].grossCreditSalesBase, 78000);
  assert.equal(custSum[0].feesBase, 1100);
  assert.equal(custSum[0].receiptsBase, 10000);
  assert.equal(custSum[0].closingBalance, 71100);

  // 4. Customer sales detailed (item search)
  const custDet = computeCustomerSalesDetailedReport({
    invoices: [postedYerInv, postedSarInv, draftInv],
    itemSearch: 'بطاطس',
  });
  assert.equal(custDet.length, 1);
  assert.equal(custDet[0].totalWithFeesNative, 50400);

  // 5. Customer invoices report
  const custInvs = computeCustomerInvoicesReport({
    invoices: [postedYerInv, postedSarInv, draftInv],
    customerIds: ['c_1'],
  });
  assert.equal(custInvs.length, 2);

  // 6. Supplier invoices summary
  const supSum = computeSupplierInvoicesSummaryReport({
    farmers,
    supplierGroups,
    invoices: [postedYerInv, postedSarInv, draftInv],
  });
  assert.equal(supSum.length, 1);
  assert.equal(supSum[0].invoiceCount, 2);
  // YER sales 100,000 + SAR sales (200 * 140 = 28,000) = 128,000
  assert.equal(supSum[0].totalSalesBase, 128000);

  // 7. Supplier invoices detailed (posted vs includeDrafts)
  const supDetPosted = computeSupplierInvoicesDetailedReport({
    invoices: [postedYerInv, postedSarInv, draftInv],
    farmers,
    supplierGroups,
    includeDrafts: false,
  });
  assert.equal(supDetPosted.length, 2);

  const supDetWithDraft = computeSupplierInvoicesDetailedReport({
    invoices: [postedYerInv, postedSarInv, draftInv],
    farmers,
    supplierGroups,
    includeDrafts: true,
  });
  assert.equal(supDetWithDraft.length, 3);
});



