import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSeedData, ORG_ID } from '../src/data/seedData';
import { InMemoryErpRepository, setActiveRepository } from '../src/repositories';
import {
  approvePurchaseOrder,
  postGoodsReceipt,
  postPurchaseInvoice,
  postPurchaseReturn,
  reversePurchaseInvoice,
  saveGoodsReceipt,
  savePurchaseInvoice,
  savePurchaseOrder,
  savePurchaseReturn,
} from '../src/services/erp/purchaseService';
import {
  approveSalesOrder,
  postCommercialSalesInvoice,
  postSalesReturn,
  saveCommercialSalesInvoice,
  saveSalesOrder,
  saveSalesReturn,
} from '../src/services/erp/commercialSalesService';
import { setActiveActor, setActiveTenantScope } from '../src/services/erp/tenant';
import {
  CommercialSalesInvoice,
  GoodsReceipt,
  InventoryCostLayer,
  InventoryMovement,
  JournalEntry,
  PurchaseInvoice,
  PurchaseOrder,
  PurchaseReturn,
  SalesOrder,
  SalesReturn,
  StockReservation,
} from '../src/types/accounting';
import {
  computeInventoryGlReconciliation,
  computeWarehouseStockPositions,
} from '../src/utils/commercialInventory';
import { calculateJournalBalance, generateId } from '../src/utils/format';

async function setupCommercialErpRepo() {
  const repo = new InMemoryErpRepository();
  setActiveRepository(repo);
  setActiveTenantScope(ORG_ID, 'branch_main');
  setActiveActor({ uid: 'user_admin', name: 'مدير النظام', email: 'admin@farmertrust.test' });

  const seed = buildSeedData('user_admin');
  await repo.upsert('companies', ORG_ID, {
    id: ORG_ID,
    orgId: ORG_ID,
    name: 'شركة اختبار المشتريات والمبيعات',
    defaultCurrencyCode: 'YER',
    allowNegativeCommercialStock: false,
    autoReserveOnSalesOrder: true,
    defaultInventoryValuationMethod: 'fifo',
    requireGrnBeforePurchaseInvoice: false,
  });

  await Promise.all([
    ...seed.chartAccounts.map((a) =>
      repo.upsert('chart_accounts', a.id, {
        ...a,
        openingBalance: a.id === 'acc_1106' ? 0 : a.openingBalance,
      } as unknown as Record<string, unknown>)
    ),
    ...seed.currencies.map((c) => repo.upsert('currencies', c.id, c as unknown as Record<string, unknown>)),
    ...seed.measureUnits.map((u) => repo.upsert('measure_units', u.id, u as unknown as Record<string, unknown>)),
    ...seed.warehouses.map((w) => repo.upsert('warehouses', w.id, w as unknown as Record<string, unknown>)),
    ...seed.warehouseLocations.map((l) =>
      repo.upsert('warehouse_locations', l.id, l as unknown as Record<string, unknown>)
    ),
    ...seed.produceItems.map((p) => repo.upsert('produce_items', p.id, p as unknown as Record<string, unknown>)),
    ...seed.productUnitConversions.map((c) =>
      repo.upsert('product_unit_conversions', c.id, c as unknown as Record<string, unknown>)
    ),
    ...seed.farmers.map((f) => repo.upsert('farmers', f.id, f as unknown as Record<string, unknown>)),
    ...seed.customers.map((c) => repo.upsert('customers', c.id, c as unknown as Record<string, unknown>)),
    ...seed.cashboxes.map((cb) => repo.upsert('cashboxes', cb.id, cb as unknown as Record<string, unknown>)),
  ]);

  await repo.upsert('users', 'user_admin', {
    id: 'user_admin',
    uid: 'user_admin',
    orgId: ORG_ID,
    name: 'مدير النظام',
    role: 'SYSTEM_ADMIN',
    isActive: true,
  });

  await repo.upsert('users', 'user_rep_capped', {
    id: 'user_rep_capped',
    uid: 'user_rep_capped',
    orgId: ORG_ID,
    name: 'مندوب مبيعات محدود الخصم',
    role: 'SALES_CLERK',
    maxDiscountPercent: 5,
    isActive: true,
  });

  return repo;
}

test('full PO -> GRN (2104 GRNI) -> Purchase Invoice (with landed expenses) -> Duplicate guard -> Sales Order -> Sales Return -> GL reconciliation', async () => {
  const repo = await setupCommercialErpRepo();

  // 1. Purchase Order: 10 baskets potato @ 5000 = 50,000
  const po: PurchaseOrder = {
    id: 'po_1',
    orgId: ORG_ID,
    orderNo: 'PO-1001',
    date: '2026-12-01',
    supplierId: 'sup_comm_1',
    supplierName: 'شركة الروضة للمدخلات والتجارة الزراعية',
    warehouseId: 'wh_main',
    warehouseName: 'المخزن الرئيسي - الوكالة',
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
        qty: 10,
        baseQty: 10,
        unitPrice: 5000,
        discountPercent: 0,
        discountAmount: 0,
        taxRate: 0,
        taxAmount: 0,
        lineTotal: 50000,
      },
    ],
    subtotal: 50000,
    discountTotal: 0,
    taxTotal: 0,
    netTotal: 50000,
    status: 'draft',
    createdBy: 'user_admin',
  };
  await savePurchaseOrder(po, true);
  await approvePurchaseOrder('po_1');

  // 2. Goods Receipt from PO -> posts Inventory (50,000) / GRNI 2104 (50,000)
  const grn: GoodsReceipt = {
    id: 'grn_1',
    orgId: ORG_ID,
    receiptNo: 'GRN-1001',
    date: '2026-12-02',
    purchaseOrderId: 'po_1',
    purchaseOrderNo: 'PO-1001',
    supplierId: 'sup_comm_1',
    supplierName: 'شركة الروضة للمدخلات والتجارة الزراعية',
    warehouseId: 'wh_main',
    warehouseName: 'المخزن الرئيسي - الوكالة',
    currencyCode: 'YER',
    exchangeRate: 1,
    notes: '',
    lines: po.lines,
    totalAmount: 50000,
    status: 'draft',
    isPosted: false,
    createdBy: 'user_admin',
  };
  await saveGoodsReceipt(grn, true);
  await postGoodsReceipt('grn_1');

  const updatedPo = await repo.getById<PurchaseOrder>('purchase_orders', 'po_1');
  assert.equal(updatedPo?.status, 'received');

  // 3. Purchase Invoice linked to GRN with 5,000 additional freight expense -> total 55,000 (effective unit cost 5500)
  const pi: PurchaseInvoice = {
    id: 'pi_1',
    orgId: ORG_ID,
    invoiceNo: 'PI-1001',
    supplierInvoiceNo: 'SUP-INV-77',
    date: '2026-12-02',
    goodsReceiptId: 'grn_1',
    goodsReceiptNo: 'GRN-1001',
    supplierId: 'sup_comm_1',
    supplierName: 'شركة الروضة للمدخلات والتجارة الزراعية',
    warehouseId: 'wh_main',
    warehouseName: 'المخزن الرئيسي - الوكالة',
    currencyCode: 'YER',
    exchangeRate: 1,
    paymentType: 'آجل',
    notes: '',
    lines: po.lines,
    additionalExpenses: [
      {
        id: 'exp_1',
        label: 'أجور شحن ونقل',
        category: 'freight',
        amount: 5000,
        allocationMethod: 'value',
      },
    ],
    expenseAllocationMethod: 'value',
    subtotal: 50000,
    discountTotal: 0,
    taxTotal: 0,
    additionalExpensesTotal: 5000,
    netTotal: 55000,
    paidAmount: 0,
    remainingAmount: 55000,
    status: 'draft',
    isPosted: false,
    createdBy: 'user_admin',
  };
  await savePurchaseInvoice(pi, true);
  await postPurchaseInvoice('pi_1');

  const layers = await repo.listByOrg<InventoryCostLayer>('inventory_cost_layers', ORG_ID);
  assert.equal(layers.length, 1);
  assert.equal(layers[0].unitCost, 5000);
  assert.equal(layers[0].allocatedExtraCostPerUnit, 500);
  assert.equal(layers[0].totalValueRemaining, 55000);

  await assert.rejects(
    () =>
      savePurchaseInvoice(
        {
          ...pi,
          id: 'pi_dup',
          invoiceNo: 'PI-1002',
          goodsReceiptId: undefined,
        },
        true
      ),
    /قيد تكرار فاتورة المورد/
  );

  let [movements, reservations, chartAccounts, journals] = await Promise.all([
    repo.listByOrg<InventoryMovement>('inventory_movements', ORG_ID),
    repo.listByOrg<StockReservation>('stock_reservations', ORG_ID),
    repo.listByOrg('chart_accounts', ORG_ID),
    repo.listByOrg<JournalEntry>('journal_entries', ORG_ID),
  ]);
  let positions = computeWarehouseStockPositions({ movements, reservations, costLayers: layers });
  let recon = computeInventoryGlReconciliation({
    stockPositions: positions,
    chartAccounts: chartAccounts as never,
    journalEntries: journals,
  });
  assert.equal(recon.ownedStockTotalValue, 55000);
  assert.equal(recon.glInventoryBalance, 55000);
  assert.equal(recon.isMatched, true);

  const grniNet = journals.reduce(
    (sum, je) =>
      sum +
      (je.lines || [])
        .filter((l) => l.accountCode === '2104')
        .reduce((s, l) => s + l.credit - l.debit, 0),
    0
  );
  assert.equal(grniNet, 0);

  // 4. Sales Order -> Approve (reserves 4 baskets) -> Commercial Sales Invoice (sells 4 @ 8000 = 32,000)
  const so: SalesOrder = {
    id: 'so_1',
    orgId: ORG_ID,
    orderNo: 'SO-1001',
    date: '2026-12-03',
    customerId: 'cus_1',
    customerName: 'تاجر الجملة - خالد المحمدي',
    warehouseId: 'wh_main',
    warehouseName: 'المخزن الرئيسي - الوكالة',
    currencyCode: 'YER',
    exchangeRate: 1,
    autoReserveStock: true,
    notes: '',
    lines: [
      {
        id: 'sol_1',
        productId: 'item_potato',
        itemName: 'بطاط',
        unit: 'سلة',
        baseUnit: 'سلة',
        conversionFactor: 1,
        qty: 4,
        baseQty: 4,
        unitPrice: 8000,
        discountPercent: 0,
        discountAmount: 0,
        taxRate: 0,
        taxAmount: 0,
        lineTotal: 32000,
        unitCost: 0,
        cogsAmount: 0,
        grossProfit: 32000,
      },
    ],
    subtotal: 32000,
    discountTotal: 0,
    taxTotal: 0,
    netTotal: 32000,
    status: 'draft',
    createdBy: 'user_admin',
  };
  await saveSalesOrder(so, true);
  await approveSalesOrder('so_1');

  reservations = await repo.listByOrg<StockReservation>('stock_reservations', ORG_ID);
  positions = computeWarehouseStockPositions({ movements, reservations, costLayers: layers });
  const posAfterRes = positions.find((p) => p.productId === 'item_potato' && p.warehouseId === 'wh_main');
  assert.equal(posAfterRes?.physicalAvailableQty, 10);
  assert.equal(posAfterRes?.reservedQty, 4);
  assert.equal(posAfterRes?.availableToSellQty, 6);

  const csInv: CommercialSalesInvoice = {
    id: 'cs_1',
    orgId: ORG_ID,
    invoiceNo: 'CS-1001',
    date: '2026-12-03',
    salesOrderId: 'so_1',
    customerId: 'cus_1',
    customerName: 'تاجر الجملة - خالد المحمدي',
    warehouseId: 'wh_main',
    warehouseName: 'المخزن الرئيسي - الوكالة',
    currencyCode: 'YER',
    exchangeRate: 1,
    paymentType: 'آجل',
    notes: '',
    lines: so.lines,
    subtotal: 32000,
    lineDiscountTotal: 0,
    headerDiscount: 0,
    taxTotal: 0,
    additionalFees: 0,
    netTotal: 32000,
    paidAmount: 0,
    remainingAmount: 32000,
    totalCogs: 0,
    grossProfit: 32000,
    profitMarginPercent: 100,
    status: 'draft',
    isPosted: false,
    createdBy: 'user_admin',
  };
  await saveCommercialSalesInvoice(csInv, true);
  await postCommercialSalesInvoice('cs_1');

  const postedCs = await repo.getById<CommercialSalesInvoice>('commercial_sales_invoices', 'cs_1');
  assert.equal(postedCs?.isPosted, true);
  assert.equal(postedCs?.totalCogs, 22000);
  assert.equal(postedCs?.grossProfit, 10000);

  const updatedRes = await repo.getById<StockReservation>('stock_reservations', reservations[0].id);
  assert.equal(updatedRes?.status, 'consumed');
  assert.equal(updatedRes?.remainingBaseQty, 0);

  // 5. Sales Return: 1 damaged basket + 1 saleable basket from CS-1001
  const sr: SalesReturn = {
    id: 'sr_1',
    orgId: ORG_ID,
    returnNo: 'SR-1001',
    date: '2026-12-04',
    originalInvoiceId: 'cs_1',
    originalInvoiceNo: 'CS-1001',
    customerId: 'cus_1',
    customerName: 'تاجر الجملة - خالد المحمدي',
    warehouseId: 'wh_main',
    warehouseName: 'المخزن الرئيسي - الوكالة',
    currencyCode: 'YER',
    exchangeRate: 1,
    refundMode: 'reduce_ar',
    notes: '',
    lines: [
      {
        id: 'srl_1',
        productId: 'item_potato',
        itemName: 'بطاط',
        unit: 'سلة',
        baseUnit: 'سلة',
        conversionFactor: 1,
        qty: 1,
        baseQty: 1,
        unitPrice: 8000,
        discountPercent: 0,
        discountAmount: 0,
        taxRate: 0,
        taxAmount: 0,
        lineTotal: 8000,
        unitCost: 5500,
        cogsAmount: 5500,
        grossProfit: 2500,
        deliveryCondition: 'saleable',
      },
      {
        id: 'srl_2',
        productId: 'item_potato',
        itemName: 'بطاط',
        unit: 'سلة',
        baseUnit: 'سلة',
        conversionFactor: 1,
        qty: 1,
        baseQty: 1,
        unitPrice: 8000,
        discountPercent: 0,
        discountAmount: 0,
        taxRate: 0,
        taxAmount: 0,
        lineTotal: 8000,
        unitCost: 5500,
        cogsAmount: 5500,
        grossProfit: 2500,
        deliveryCondition: 'damaged',
      },
    ],
    subtotal: 16000,
    taxTotal: 0,
    netTotal: 16000,
    totalCogsRestored: 11000,
    status: 'draft',
    isPosted: false,
    createdBy: 'user_admin',
  };
  await saveSalesReturn(sr, true);
  await postSalesReturn('sr_1');

  const [finalMovs, finalRes, finalLayers, finalJournals] = await Promise.all([
    repo.listByOrg<InventoryMovement>('inventory_movements', ORG_ID),
    repo.listByOrg<StockReservation>('stock_reservations', ORG_ID),
    repo.listByOrg<InventoryCostLayer>('inventory_cost_layers', ORG_ID),
    repo.listByOrg<JournalEntry>('journal_entries', ORG_ID),
  ]);
  const finalPositions = computeWarehouseStockPositions({
    movements: finalMovs,
    reservations: finalRes,
    costLayers: finalLayers,
  });
  const finalRecon = computeInventoryGlReconciliation({
    stockPositions: finalPositions,
    chartAccounts: chartAccounts as never,
    journalEntries: finalJournals,
  });
  assert.equal(finalRecon.ownedStockTotalValue, 38500);
  assert.equal(finalRecon.glInventoryBalance, 38500);
  assert.equal(finalRecon.isMatched, true);

  for (const je of finalJournals) {
    const bal = calculateJournalBalance(je.lines, je.exchangeRate);
    assert.equal(bal.isBalanced, true, `Journal ${je.entryNo} is unbalanced by ${bal.diff}`);
  }
});

test('purchase return, direct purchase reverse guard, actor discount cap, and customer credit limit enforcement', async () => {
  const repo = await setupCommercialErpRepo();

  const piDirect: PurchaseInvoice = {
    id: 'pi_direct',
    orgId: ORG_ID,
    invoiceNo: 'PI-2001',
    supplierInvoiceNo: 'SUP-2001',
    date: '2026-12-01',
    supplierId: 'sup_comm_1',
    supplierName: 'شركة الروضة للمدخلات والتجارة الزراعية',
    warehouseId: 'wh_main',
    warehouseName: 'المخزن الرئيسي - الوكالة',
    currencyCode: 'YER',
    exchangeRate: 1,
    paymentType: 'آجل',
    expenseAllocationMethod: 'value',
    notes: '',
    lines: [
      {
        id: 'pl1',
        productId: 'item_tomato',
        itemName: 'طماط',
        unit: 'سلة',
        baseUnit: 'سلة',
        conversionFactor: 1,
        qty: 10,
        baseQty: 10,
        unitPrice: 4000,
        discountPercent: 0,
        discountAmount: 0,
        taxRate: 0,
        taxAmount: 0,
        lineTotal: 40000,
      },
    ],
    additionalExpenses: [],
    subtotal: 40000,
    discountTotal: 0,
    taxTotal: 0,
    additionalExpensesTotal: 0,
    netTotal: 40000,
    paidAmount: 0,
    remainingAmount: 40000,
    status: 'draft',
    isPosted: false,
    createdBy: 'user_admin',
  };
  await savePurchaseInvoice(piDirect, true);
  await postPurchaseInvoice('pi_direct');

  const pret: PurchaseReturn = {
    id: 'pret_1',
    orgId: ORG_ID,
    returnNo: 'PR-2001',
    date: '2026-12-02',
    originalInvoiceId: 'pi_direct',
    originalInvoiceNo: 'PI-2001',
    supplierId: 'sup_comm_1',
    supplierName: 'شركة الروضة للمدخلات والتجارة الزراعية',
    warehouseId: 'wh_main',
    warehouseName: 'المخزن الرئيسي - الوكالة',
    currencyCode: 'YER',
    exchangeRate: 1,
    settlementMode: 'reduce_ap',
    notes: '',
    lines: [
      {
        id: 'prl1',
        productId: 'item_tomato',
        itemName: 'طماط',
        unit: 'سلة',
        baseUnit: 'سلة',
        conversionFactor: 1,
        qty: 2,
        baseQty: 2,
        unitPrice: 4000,
        discountPercent: 0,
        discountAmount: 0,
        taxRate: 0,
        taxAmount: 0,
        lineTotal: 8000,
      },
    ],
    subtotal: 8000,
    taxTotal: 0,
    netTotal: 8000,
    status: 'draft',
    isPosted: false,
    createdBy: 'user_admin',
  };
  await savePurchaseReturn(pret, true);
  await postPurchaseReturn('pret_1');

  await assert.rejects(() => reversePurchaseInvoice('pi_direct'), /تم صرفه\/بيعه بالفعل/);

  setActiveActor({ uid: 'user_rep_capped', name: 'مندوب محدود' });
  await assert.rejects(
    () =>
      saveCommercialSalesInvoice(
        {
          id: 'cs_disc_fail',
          orgId: ORG_ID,
          invoiceNo: 'CS-DISC-1',
          date: '2026-12-03',
          customerId: 'cus_1',
          customerName: 'تاجر الجملة - خالد المحمدي',
          warehouseId: 'wh_main',
          warehouseName: 'المخزن الرئيسي - الوكالة',
          currencyCode: 'YER',
          exchangeRate: 1,
          paymentType: 'نقد',
          cashboxId: 'cb_main',
          notes: '',
          lines: [
            {
              id: 'l1',
              productId: 'item_tomato',
              itemName: 'طماط',
              unit: 'سلة',
              baseUnit: 'سلة',
              conversionFactor: 1,
              qty: 2,
              baseQty: 2,
              unitPrice: 5000,
              discountPercent: 10,
              discountAmount: 1000,
              taxRate: 0,
              taxAmount: 0,
              lineTotal: 9000,
              unitCost: 0,
              cogsAmount: 0,
              grossProfit: 9000,
            },
          ],
          subtotal: 10000,
          lineDiscountTotal: 1000,
          headerDiscount: 0,
          taxTotal: 0,
          additionalFees: 0,
          netTotal: 9000,
          paidAmount: 9000,
          remainingAmount: 0,
          totalCogs: 0,
          grossProfit: 9000,
          profitMarginPercent: 100,
          status: 'draft',
          isPosted: false,
          createdBy: 'user_rep_capped',
        },
        true
      ),
    /تتجاوز الحد الأقصى المسموح به للمستخدم/
  );

  setActiveActor({ uid: 'user_admin', name: 'مدير النظام' });
  await repo.upsert('customers', 'cust_limited', {
    id: 'cust_limited',
    orgId: ORG_ID,
    name: 'عميل بسقف ائتمان منخفض',
    creditLimit: 5000,
    openingBalance: 0,
    isActive: true,
    createdBy: 'user_admin',
  });

  const overCreditId = generateId('cs');
  await saveCommercialSalesInvoice(
    {
      id: overCreditId,
      orgId: ORG_ID,
      invoiceNo: 'CS-CL-1',
      date: '2026-12-03',
      customerId: 'cust_limited',
      customerName: 'عميل بسقف ائتمان منخفض',
      warehouseId: 'wh_main',
      warehouseName: 'المخزن الرئيسي - الوكالة',
      currencyCode: 'YER',
      exchangeRate: 1,
      paymentType: 'آجل',
      notes: '',
      lines: [
        {
          id: 'l1',
          productId: 'item_tomato',
          itemName: 'طماط',
          unit: 'سلة',
          baseUnit: 'سلة',
          conversionFactor: 1,
          qty: 2,
          baseQty: 2,
          unitPrice: 5000,
          discountPercent: 0,
          discountAmount: 0,
          taxRate: 0,
          taxAmount: 0,
          lineTotal: 10000,
          unitCost: 0,
          cogsAmount: 0,
          grossProfit: 10000,
        },
      ],
      subtotal: 10000,
      lineDiscountTotal: 0,
      headerDiscount: 0,
      taxTotal: 0,
      additionalFees: 0,
      netTotal: 10000,
      paidAmount: 0,
      remainingAmount: 10000,
      totalCogs: 0,
      grossProfit: 10000,
      profitMarginPercent: 100,
      status: 'draft',
      isPosted: false,
      createdBy: 'user_admin',
    },
    true
  );

  await assert.rejects(() => postCommercialSalesInvoice(overCreditId), /تجاوز الحد الائتماني/);
});
