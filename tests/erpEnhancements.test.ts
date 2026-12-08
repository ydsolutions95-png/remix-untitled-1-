import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSeedData, ORG_ID } from '../src/data/seedData';
import { InMemoryErpRepository, setActiveRepository } from '../src/repositories';
import { softDeleteCommercialDraft } from '../src/services/erp/commercialDraftService';
import {
  postPurchaseInvoice,
  savePurchaseInvoice,
  savePurchaseOrder,
} from '../src/services/erp/purchaseService';
import {
  computeNextRecurringDate,
  executeRecurringTemplate,
  saveRecurringTemplate,
} from '../src/services/erp/recurringService';
import { setActiveActor, setActiveTenantScope } from '../src/services/erp/tenant';
import {
  Branch,
  CommercialSalesInvoice,
  ConsignmentInvoice,
  JournalEntry,
  PurchaseInvoice,
  PurchaseOrder,
  RecurringTemplate,
  SalesReturn,
  UserProfile,
} from '../src/types/accounting';
import {
  calculateJournalBalance,
  computeFeesReport,
  computeItemProfitsReport,
  formatDateSlash,
  formatDateTimeSlash,
  getDefaultDocumentDateRange,
  isBranchAllowedForRecord,
} from '../src/utils/format';
import {
  ALL_ACTIONS,
  ALL_DOMAIN_PERMISSIONS,
  canAccessTab,
  getPermittedBranches,
  hasDomainPermission,
  hasPermission,
  PERMISSION_CATEGORY_LABELS,
} from '../src/utils/rbac';

async function setupErpTestRepo() {
  const repo = new InMemoryErpRepository();
  setActiveRepository(repo);
  setActiveTenantScope(ORG_ID, 'branch_main');
  setActiveActor({ uid: 'user_admin', name: 'مدير النظام', email: 'admin@farmertrust.test' });

  const seed = buildSeedData('user_admin');
  await repo.upsert('companies', ORG_ID, {
    id: ORG_ID,
    orgId: ORG_ID,
    name: 'شركة اختبار التحديثات',
    defaultCurrencyCode: 'YER',
    allowNegativeCommercialStock: false,
    autoReserveOnSalesOrder: true,
    defaultInventoryValuationMethod: 'fifo',
    requireGrnBeforePurchaseInvoice: false,
  });

  await Promise.all([
    ...seed.chartAccounts.map((a) =>
      repo.upsert('chart_accounts', a.id, a as unknown as Record<string, unknown>)
    ),
    ...seed.currencies.map((c) =>
      repo.upsert('currencies', c.id, c as unknown as Record<string, unknown>)
    ),
    ...seed.warehouses.map((w) =>
      repo.upsert('warehouses', w.id, w as unknown as Record<string, unknown>)
    ),
    ...seed.produceItems.map((p) =>
      repo.upsert('produce_items', p.id, p as unknown as Record<string, unknown>)
    ),
    ...seed.farmers.map((f) =>
      repo.upsert('farmers', f.id, f as unknown as Record<string, unknown>)
    ),
    ...seed.customers.map((c) =>
      repo.upsert('customers', c.id, c as unknown as Record<string, unknown>)
    ),
    ...seed.cashboxes.map((cb) =>
      repo.upsert('cashboxes', cb.id, cb as unknown as Record<string, unknown>)
    ),
  ]);

  await repo.upsert('users', 'user_admin', {
    id: 'user_admin',
    uid: 'user_admin',
    orgId: ORG_ID,
    name: 'مدير النظام',
    role: 'SYSTEM_ADMIN',
    status: 'active',
    isActive: true,
  });

  return { repo, seed };
}

test('formatDateSlash, formatDateTimeSlash, and getDefaultDocumentDateRange normalize to yyyy/mm/dd', () => {
  assert.equal(formatDateSlash('2026-12-07'), '2026/12/07');
  assert.equal(formatDateSlash('2026-5-3T14:30:00Z'), '2026/05/03');
  assert.equal(formatDateSlash(new Date(2026, 0, 9)), '2026/01/09');
  assert.equal(formatDateSlash({ seconds: Date.UTC(2026, 10, 15, 12, 0) / 1000 }), '2026/11/15');
  assert.equal(formatDateSlash(null), '');

  assert.equal(formatDateTimeSlash('2026-12-07T09:45:00Z'), '2026/12/07 09:45');

  const customRange = getDefaultDocumentDateRange({
    defaultDocumentFromDate: '2026-01-01',
    defaultDocumentToDate: '2026-12-31',
  });
  assert.deepEqual(customRange, { fromDate: '2026-01-01', toDate: '2026-12-31' });

  const fallbackRange = getDefaultDocumentDateRange(
    { defaultDocumentFromDate: '', defaultDocumentToDate: '' },
    '2026-02-01',
    '2026-02-28'
  );
  assert.deepEqual(fallbackRange, { fromDate: '2026-02-01', toDate: '2026-02-28' });
});

test('isBranchAllowedForRecord enforces permittedBranches and multi-branch selection', () => {
  const branches: Branch[] = [
    { id: 'branch_main', orgId: ORG_ID, code: 'BR-1', name: 'الفرع الرئيسي', city: 'صنعاء', warehouseName: 'الرئيسي', isMain: true, isActive: true, createdBy: 'user_admin' },
    { id: 'branch_south', orgId: ORG_ID, code: 'BR-2', name: 'فرع الجنوب', city: 'عدن', warehouseName: 'الجنوب', isMain: false, isActive: true, createdBy: 'user_admin' },
  ];

  assert.equal(isBranchAllowedForRecord(undefined, [], branches), true);
  assert.equal(isBranchAllowedForRecord('branch_south', [], [branches[0]]), false);
  assert.equal(isBranchAllowedForRecord('branch_south', ['branch_south'], branches), true);
  assert.equal(isBranchAllowedForRecord('branch_main', ['branch_south'], branches), false);
});

test('computeFeesReport returns brokerName and supports brokerNames & branchIds filters', () => {
  const baseInvoice: ConsignmentInvoice = {
    id: 'inv_1',
    orgId: ORG_ID,
    branchId: 'branch_main',
    refNo: '1001',
    entryNo: 'JE-1001',
    date: '2026-12-05',
    center: 'المركز الرئيسي',
    accountNo: '2101',
    extraNo: '',
    farmerId: 'f_1',
    farmerName: 'أحمد المزارع',
    brokerName: 'سعيد الدلال',
    driverName: '',
    saleType: 'آجل',
    currencyCode: 'YER',
    exchangeRate: 1,
    defaultItem: 'بطاط',
    unit: 'سلة',
    cashboxId: 'cb_main',
    commissionRate: 5,
    commissionEnabled: true,
    manualCommission: null,
    isSuspended: false,
    pinItem: false,
    discounts: 0,
    paidAmount: 0,
    notes: '',
    createdBy: 'user_admin',
    expenses: { bags: 0, worker: 0, gate: 0, cash: 0, guard: 0 },
    cashLines: [],
    creditLines: [
      {
        id: 'cl_1',
        date: '2026-12-05',
        customerId: 'cus_1',
        customerName: 'عميل أول',
        item: 'بطاط',
        qty: 10,
        price: 1000,
        fees: 250,
        currencyCode: 'YER',
        exchangeRate: 1,
        sortOrder: 0,
      },
    ],
    status: 'posted',
    isPosted: true,
  };

  const secondInvoice: ConsignmentInvoice = {
    ...baseInvoice,
    id: 'inv_2',
    branchId: 'branch_north',
    refNo: '1002',
    brokerName: 'علي الدلال',
    creditLines: [
      {
        id: 'cl_2',
        date: '2026-12-06',
        customerId: 'cus_2',
        customerName: 'عميل ثاني',
        item: 'طماط',
        qty: 5,
        price: 2000,
        fees: 400,
        currencyCode: 'SAR',
        exchangeRate: 140,
        sortOrder: 0,
      },
    ],
  };

  const filteredByBroker = computeFeesReport({
    invoices: [baseInvoice, secondInvoice],
    brokerNames: ['سعيد الدلال'],
  });
  assert.equal(filteredByBroker.length, 1);
  assert.equal(filteredByBroker[0].brokerName, 'سعيد الدلال');
  assert.equal(filteredByBroker[0].feeBase, 250);

  const filteredByBranch = computeFeesReport({
    invoices: [baseInvoice, secondInvoice],
    branchIds: ['branch_north'],
  });
  assert.equal(filteredByBranch.length, 1);
  assert.equal(filteredByBranch[0].refNo, '1002');
  assert.equal(filteredByBranch[0].feeBase, 56000);
});

test('computeItemProfitsReport aggregates sales, proportional header discounts, COGS, returns, and filters', () => {
  const { seed } = buildSeedData('user_admin')
    ? { seed: buildSeedData('user_admin') }
    : { seed: buildSeedData('user_admin') };

  const salesInvoices: CommercialSalesInvoice[] = [
    {
      id: 'cs_p1',
      orgId: ORG_ID,
      branchId: 'branch_main',
      invoiceNo: 'CS-101',
      date: '2026-12-04',
      customerId: 'cus_1',
      customerName: 'عميل 1',
      warehouseId: 'wh_main',
      warehouseName: 'المخزن الرئيسي',
      currencyCode: 'YER',
      exchangeRate: 1,
      paymentType: 'آجل',
      notes: '',
      lines: [
        {
          id: 'l1',
          productId: 'item_potato',
          itemName: 'بطاط',
          unit: 'سلة',
          baseUnit: 'سلة',
          conversionFactor: 1,
          qty: 10,
          baseQty: 10,
          unitPrice: 1000,
          discountPercent: 10,
          discountAmount: 1000,
          taxRate: 0,
          taxAmount: 0,
          lineTotal: 9000,
          unitCost: 500,
          cogsAmount: 5000,
          grossProfit: 4000,
        },
        {
          id: 'l2',
          productId: 'item_tomato',
          itemName: 'طماط',
          unit: 'سلة',
          baseUnit: 'سلة',
          conversionFactor: 1,
          qty: 5,
          baseQty: 5,
          unitPrice: 200,
          discountPercent: 0,
          discountAmount: 0,
          taxRate: 0,
          taxAmount: 0,
          lineTotal: 1000,
          unitCost: 120,
          cogsAmount: 600,
          grossProfit: 400,
        },
      ],
      subtotal: 11000,
      lineDiscountTotal: 1000,
      headerDiscount: 1000, // 10% across 10,000 net-before-header => 900 on potato, 100 on tomato
      taxTotal: 0,
      additionalFees: 0,
      netTotal: 9000,
      paidAmount: 0,
      remainingAmount: 9000,
      totalCogs: 5600,
      grossProfit: 3400,
      profitMarginPercent: 37.78,
      status: 'posted',
      isPosted: true,
      createdBy: 'user_admin',
    },
  ];

  const salesReturns: SalesReturn[] = [
    {
      id: 'sr_p1',
      orgId: ORG_ID,
      branchId: 'branch_main',
      returnNo: 'SR-101',
      date: '2026-12-05',
      originalInvoiceId: 'cs_p1',
      originalInvoiceNo: 'CS-101',
      customerId: 'cus_1',
      customerName: 'عميل 1',
      warehouseId: 'wh_main',
      warehouseName: 'المخزن الرئيسي',
      currencyCode: 'YER',
      exchangeRate: 1,
      refundMode: 'reduce_ar',
      notes: '',
      lines: [
        {
          id: 'rl1',
          productId: 'item_potato',
          itemName: 'بطاط',
          unit: 'سلة',
          baseUnit: 'سلة',
          conversionFactor: 1,
          qty: 2,
          baseQty: 2,
          unitPrice: 900,
          discountPercent: 0,
          discountAmount: 0,
          taxRate: 0,
          taxAmount: 0,
          lineTotal: 1800,
          unitCost: 500,
          cogsAmount: 1000,
          grossProfit: 800,
          deliveryCondition: 'saleable',
        },
      ],
      subtotal: 1800,
      taxTotal: 0,
      netTotal: 1800,
      totalCogsRestored: 1000,
      status: 'posted',
      isPosted: true,
      createdBy: 'user_admin',
    },
  ];

  const rows = computeItemProfitsReport({
    salesInvoices,
    salesReturns,
    produceItems: seed.produceItems,
    branchIds: ['branch_main'],
    warehouseIds: ['wh_main'],
    customerIds: ['cus_1'],
    currencyCodes: ['YER'],
  });

  assert.equal(rows.length, 2);
  const potato = rows.find((r) => r.productId === 'item_potato');
  assert.ok(potato);
  assert.equal(potato.soldBaseQty, 10);
  assert.equal(potato.returnedBaseQty, 2);
  assert.equal(potato.netSoldBaseQty, 8);
  assert.equal(potato.grossSalesBase, 10000);
  assert.equal(potato.discountBase, 1900);
  assert.equal(potato.netSalesBase, 6300); // 8100 - 1800
  assert.equal(potato.cogsBase, 4000); // 5000 - 1000
  assert.equal(potato.netProfitBase, 2300);

  const filteredProduct = computeItemProfitsReport({
    salesInvoices,
    salesReturns,
    produceItems: seed.produceItems,
    productIds: ['item_tomato'],
  });
  assert.equal(filteredProduct.length, 1);
  assert.equal(filteredProduct[0].productId, 'item_tomato');
  assert.equal(filteredProduct[0].netProfitBase, 300); // 900 - 600
});

test('RBAC enforces permission categories, inactive status lock, customPermissions, and branch scoping', () => {
  assert.deepEqual(Object.keys(PERMISSION_CATEGORY_LABELS).sort(), ['commercial', 'consignment', 'general']);
  assert.ok(ALL_ACTIONS.every((a) => a.category in PERMISSION_CATEGORY_LABELS));
  assert.ok(ALL_DOMAIN_PERMISSIONS.every((p) => p.category in PERMISSION_CATEGORY_LABELS));

  const suspendedUser: Pick<UserProfile, 'role' | 'status' | 'customPermissions' | 'branchId' | 'allowedBranchIds'> = {
    role: 'SALES_CLERK',
    status: 'suspended',
    customPermissions: ['reports.profit.view'],
    branchId: 'branch_main',
  };
  assert.equal(hasPermission(suspendedUser, 'view'), false);
  assert.equal(hasDomainPermission(suspendedUser, 'reports.profit.view'), false);
  assert.equal(canAccessTab(suspendedUser, 'commercial-sales'), false);

  const activeUser: Pick<UserProfile, 'role' | 'status' | 'customPermissions' | 'branchId' | 'allowedBranchIds'> = {
    role: 'SALES_CLERK',
    status: 'active',
    customPermissions: ['reports.profit.view'],
    branchId: 'branch_2',
    allowedBranchIds: ['branch_2'],
  };
  assert.equal(hasPermission(activeUser, 'create'), true);
  assert.equal(hasPermission(activeUser, 'post'), false);
  assert.equal(hasDomainPermission(activeUser, 'reports.profit.view'), true);
  assert.equal(canAccessTab(activeUser, 'commercial-reports'), true);
  assert.equal(canAccessTab(activeUser, 'settings'), false);

  const allBranches: Branch[] = [
    { id: 'branch_main', orgId: ORG_ID, code: '1', name: 'رئيسي', city: 'صنعاء', warehouseName: 'رئيسي', isMain: true, isActive: true, createdBy: 'user_admin' },
    { id: 'branch_2', orgId: ORG_ID, code: '2', name: 'فرع 2', city: 'تعز', warehouseName: 'فرع 2', isMain: false, isActive: true, createdBy: 'user_admin' },
  ];
  const permitted = getPermittedBranches(activeUser, allBranches);
  assert.deepEqual(permitted.map((b) => b.id), ['branch_2']);
});

test('recurringService calculates schedules and generates posted journal entries cleanly', async () => {
  assert.equal(computeNextRecurringDate('2026-12-01', 'weekly'), '2026-12-08');
  assert.equal(computeNextRecurringDate('2026-12-01', 'monthly'), '2027-01-01');
  assert.equal(computeNextRecurringDate('2026-12-01', 'quarterly'), '2027-03-01');
  assert.equal(computeNextRecurringDate('2026-12-01', 'custom_days', 10), '2026-12-11');

  const { repo } = await setupErpTestRepo();

  const templateInput: Omit<RecurringTemplate, 'orgId' | 'createdBy'> = {
    id: 'rec_rent_1',
    title: 'إيجار السوق الشهري',
    targetType: 'journal',
    frequency: 'monthly',
    intervalDays: 30,
    startDate: '2026-12-01',
    nextRunDate: '2026-12-01',
    autoPost: true,
    isActive: true,
    runCount: 0,
    journalPayload: {
      type: 'daily',
      currencyCode: 'YER',
      exchangeRate: 1,
      reference: 'RENT-REF',
      description: 'إثبات إيجار شهري',
      lines: [
        {
          id: 'l1',
          accountId: 'acc_5101',
          accountCode: '5101',
          accountName: 'مصاريف عمومية',
          debit: 25000,
          credit: 0,
          currencyCode: 'YER',
          exchangeRate: 1,
          description: 'مصروف إيجار',
        },
        {
          id: 'l2',
          accountId: 'acc_1101',
          accountCode: '1101',
          accountName: 'الصندوق الرئيسي',
          debit: 0,
          credit: 25000,
          currencyCode: 'YER',
          exchangeRate: 1,
          description: 'سداد إيجار',
        },
      ],
    },
  };

  await saveRecurringTemplate(templateInput, true);
  const execResult = await executeRecurringTemplate('rec_rent_1');
  assert.ok(execResult.generatedNo.startsWith('RJ-'));
  assert.equal(execResult.nextRunDate, '2027-01-01');

  const updatedTemplate = await repo.getById<RecurringTemplate>('recurring_templates', 'rec_rent_1');
  assert.equal(updatedTemplate?.runCount, 1);
  assert.equal(updatedTemplate?.nextRunDate, '2027-01-01');

  const journals = await repo.listByOrg<JournalEntry>('journal_entries', ORG_ID);
  const generatedJe = journals.find((j) => j.entryNo === execResult.generatedNo);
  assert.ok(generatedJe);
  assert.equal(generatedJe.isPosted, true);
  assert.equal(calculateJournalBalance(generatedJe.lines, generatedJe.exchangeRate).isBalanced, true);
});

test('softDeleteCommercialDraft safely deletes unposted drafts and blocks posted or linked docs', async () => {
  const { repo } = await setupErpTestRepo();

  const poDraft: PurchaseOrder = {
    id: 'po_draft_1',
    orgId: ORG_ID,
    orderNo: 'PO-D1',
    date: '2026-12-05',
    supplierId: 'sup_comm_1',
    supplierName: 'مورد تجاري',
    warehouseId: 'wh_main',
    warehouseName: 'المخزن الرئيسي',
    currencyCode: 'YER',
    exchangeRate: 1,
    notes: '',
    lines: [
      {
        id: 'pol_1',
        productId: 'item_potato',
        itemName: 'بطاط',
        unit: 'سلة',
        baseUnit: 'سلة',
        conversionFactor: 1,
        qty: 5,
        baseQty: 5,
        unitPrice: 1000,
        discountPercent: 0,
        discountAmount: 0,
        taxRate: 0,
        taxAmount: 0,
        lineTotal: 5000,
      },
    ],
    subtotal: 5000,
    discountTotal: 0,
    taxTotal: 0,
    netTotal: 5000,
    status: 'draft',
    createdBy: 'user_admin',
  };
  await savePurchaseOrder(poDraft, true);

  await softDeleteCommercialDraft({
    collectionName: 'purchase_orders',
    docId: 'po_draft_1',
    label: 'PO-D1',
  });
  const deletedPo = await repo.getById<PurchaseOrder>('purchase_orders', 'po_draft_1');
  assert.ok(deletedPo?.deletedAt);

  // Posted purchase invoice cannot be deleted with softDeleteCommercialDraft
  const piPosted: PurchaseInvoice = {
    id: 'pi_posted_1',
    orgId: ORG_ID,
    invoiceNo: 'PI-P1',
    supplierInvoiceNo: 'SUP-P1',
    date: '2026-12-05',
    supplierId: 'sup_comm_1',
    supplierName: 'مورد تجاري',
    warehouseId: 'wh_main',
    warehouseName: 'المخزن الرئيسي',
    currencyCode: 'YER',
    exchangeRate: 1,
    paymentType: 'آجل',
    expenseAllocationMethod: 'value',
    notes: '',
    lines: poDraft.lines,
    additionalExpenses: [],
    subtotal: 5000,
    discountTotal: 0,
    taxTotal: 0,
    additionalExpensesTotal: 0,
    netTotal: 5000,
    paidAmount: 0,
    remainingAmount: 5000,
    status: 'draft',
    isPosted: false,
    createdBy: 'user_admin',
  };
  await savePurchaseInvoice(piPosted, true);
  await postPurchaseInvoice('pi_posted_1');

  await assert.rejects(
    () =>
      softDeleteCommercialDraft({
        collectionName: 'purchase_invoices',
        docId: 'pi_posted_1',
        label: 'PI-P1',
      }),
    /مرحّل محاسبياً ومخزنياً/
  );
});
