import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSeedData, ORG_ID } from '../src/data/seedData';
import { InMemoryErpRepository, setActiveRepository } from '../src/repositories';
import { postCommercialSalesInvoice, saveCommercialSalesInvoice } from '../src/services/erp/commercialSalesService';
import { setActiveActor, setActiveTenantScope } from '../src/services/erp/tenant';
import {
  dispatchStockTransfer,
  postOwnershipConversion,
  postStockCount,
  receiveStockTransfer,
  saveOwnershipConversion,
  saveStockCount,
  saveStockTransfer,
} from '../src/services/erp/warehouseService';
import {
  ConsignmentReceipt,
  InventoryCostLayer,
  InventoryMovement,
  JournalEntry,
  StockCount,
  StockTransfer,
  UserProfile,
} from '../src/types/accounting';
import {
  computeInventoryGlReconciliation,
  computeWarehouseStockPositions,
  consumeCommercialStockCost,
  fromBaseQuantity,
  resolveConversionFactor,
  toBaseQuantity,
} from '../src/utils/commercialInventory';
import { calculateJournalBalance, generateId } from '../src/utils/format';
import {
  canAccessBranch,
  canAccessWarehouse,
  canViewInventoryCosts,
  canViewProfitReports,
  getEffectiveMaxDiscountPercent,
} from '../src/utils/rbac';

async function setupSeededMemoryRepo() {
  const repo = new InMemoryErpRepository();
  setActiveRepository(repo);
  setActiveTenantScope(ORG_ID, 'branch_main');
  setActiveActor({ uid: 'user_admin', name: 'مدير النظام', email: 'admin@farmertrust.test' });

  const seed = buildSeedData('user_admin');
  await repo.upsert('companies', ORG_ID, {
    id: ORG_ID,
    orgId: ORG_ID,
    name: 'شركة اختبار التجارة والوكالة',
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

  return repo;
}

test('unit conversions convert carton/ton accurately to base unit', () => {
  const seed = buildSeedData('user_admin');
  const conv = resolveConversionFactor({
    productId: 'item_potato',
    itemName: 'بطاط',
    unitName: 'شوال',
    defaultUnit: 'سلة',
    conversions: seed.productUnitConversions,
    measureUnits: seed.measureUnits,
  });
  assert.ok(conv.factor > 1);
  assert.equal(conv.baseUnit, 'سلة');
  const baseQty = toBaseQuantity(10, 2);
  assert.equal(baseQty, 20);
  assert.equal(fromBaseQuantity(baseQty, 2), 10);
});

test('strict consignment vs agency_owned separation holds 0 financial value for consignment stock and blocks commercial sales from consignment', async () => {
  const repo = await setupSeededMemoryRepo();

  await repo.upsert('inventory_movements', 'mov_cons_1', {
    id: 'mov_cons_1',
    orgId: ORG_ID,
    movementNo: 'CON-001',
    date: '2026-12-01',
    type: 'receive',
    ownership: 'consignment',
    warehouse: 'المخزن الرئيسي - الوكالة',
    warehouseId: 'wh_main',
    batchNo: 'BATCH-CON-1',
    item: 'خيار',
    productId: 'item_cucumber',
    unit: 'كرتون',
    baseUnit: 'كرتون',
    conversionFactor: 1,
    qtyIn: 50,
    qtyOut: 0,
    baseQtyIn: 50,
    baseQtyOut: 0,
    unitCost: 5200,
    qualityStatus: 'available',
    status: 'posted',
    createdBy: 'user_admin',
  } as unknown as Record<string, unknown>);

  const [movements, warehouses, items, chartAccounts, journalEntries] = await Promise.all([
    repo.listByOrg<InventoryMovement>('inventory_movements', ORG_ID),
    repo.listByOrg('warehouses', ORG_ID),
    repo.listByOrg('produce_items', ORG_ID),
    repo.listByOrg('chart_accounts', ORG_ID),
    repo.listByOrg<JournalEntry>('journal_entries', ORG_ID),
  ]);

  const positions = computeWarehouseStockPositions({
    movements,
    warehouses: warehouses as never,
    produceItems: items as never,
  });
  const conPos = positions.find((p) => p.productId === 'item_cucumber' && p.ownership === 'consignment');
  assert.ok(conPos);
  assert.equal(conPos.physicalAvailableQty, 50);
  assert.equal(conPos.totalStockValue, 0);
  assert.equal(conPos.avgUnitCost, 0);

  const recon = computeInventoryGlReconciliation({
    stockPositions: positions,
    chartAccounts: chartAccounts as never,
    journalEntries,
  });
  assert.equal(recon.consignmentStockCount, 50);
  assert.equal(recon.consignmentAssumedValuation, 0);
  assert.equal(recon.ownedStockTotalValue, 0);
  assert.equal(recon.isMatched, true);

  const invId = generateId('cs');
  await saveCommercialSalesInvoice(
    {
      id: invId,
      orgId: ORG_ID,
      invoiceNo: 'CS-BLOCK-001',
      date: '2026-12-01',
      customerId: 'cus_1',
      customerName: 'تاجر الجملة - خالد المحمدي',
      warehouseId: 'wh_main',
      warehouseName: 'المخزن الرئيسي - الوكالة',
      currencyCode: 'YER',
      exchangeRate: 1,
      paymentType: 'نقد',
      cashboxId: 'cb_main',
      lines: [
        {
          id: 'l1',
          productId: 'item_cucumber',
          itemName: 'خيار',
          unit: 'كرتون',
          baseUnit: 'كرتون',
          conversionFactor: 1,
          qty: 5,
          baseQty: 5,
          unitPrice: 6000,
          discountPercent: 0,
          discountAmount: 0,
          taxRate: 0,
          taxAmount: 0,
          lineTotal: 30000,
          unitCost: 0,
          cogsAmount: 0,
          grossProfit: 30000,
        },
      ],
      subtotal: 30000,
      lineDiscountTotal: 0,
      headerDiscount: 0,
      taxTotal: 0,
      additionalFees: 0,
      netTotal: 30000,
      paidAmount: 30000,
      remainingAmount: 0,
      totalCogs: 0,
      grossProfit: 30000,
      profitMarginPercent: 100,
      notes: '',
      status: 'draft',
      isPosted: false,
      createdBy: 'user_admin',
    },
    true
  );

  await assert.rejects(() => postCommercialSalesInvoice(invId), /الرصيد التجاري المتاح للبيع/);
});

test('FIFO vs Moving Weighted Average cost calculation selects exact layer costs', () => {
  const layers: InventoryCostLayer[] = [
    {
      id: 'layer_old',
      orgId: ORG_ID,
      date: '2026-12-01',
      warehouseId: 'wh_main',
      warehouseName: 'المخزن الرئيسي - الوكالة',
      productId: 'item_banana',
      itemName: 'موز',
      ownership: 'agency_owned',
      batchNo: 'B1',
      sourceType: 'purchase_invoice',
      sourceId: 'pi_1',
      sourceRef: 'PI-001',
      originalBaseQty: 10,
      remainingBaseQty: 10,
      unitCost: 5000,
      allocatedExtraCostPerUnit: 200,
      totalValueRemaining: 52000,
      currencyCode: 'YER',
      status: 'active',
      createdBy: 'user_admin',
    },
    {
      id: 'layer_new',
      orgId: ORG_ID,
      date: '2026-12-02',
      warehouseId: 'wh_main',
      warehouseName: 'المخزن الرئيسي - الوكالة',
      productId: 'item_banana',
      itemName: 'موز',
      ownership: 'agency_owned',
      batchNo: 'B2',
      sourceType: 'purchase_invoice',
      sourceId: 'pi_2',
      sourceRef: 'PI-002',
      originalBaseQty: 10,
      remainingBaseQty: 10,
      unitCost: 7000,
      allocatedExtraCostPerUnit: 0,
      totalValueRemaining: 70000,
      currencyCode: 'YER',
      status: 'active',
      createdBy: 'user_admin',
    },
  ];

  const fifoRes = consumeCommercialStockCost({
    valuationMethod: 'fifo',
    currentPhysicalQty: 20,
    currentStockValue: 122000,
    costLayers: layers,
    consumeBaseQty: 15,
  });
  assert.equal(fifoRes.totalCogs, 87000);
  assert.equal(fifoRes.consumedLayers.length, 2);
  assert.equal(fifoRes.consumedLayers[0].layerId, 'layer_old');
  assert.equal(fifoRes.consumedLayers[0].remainingBaseQty, 0);
  assert.equal(fifoRes.consumedLayers[1].layerId, 'layer_new');
  assert.equal(fifoRes.consumedLayers[1].remainingBaseQty, 5);

  const wacRes = consumeCommercialStockCost({
    valuationMethod: 'moving_avg',
    currentPhysicalQty: 20,
    currentStockValue: 122000,
    costLayers: layers,
    consumeBaseQty: 15,
  });
  assert.equal(wacRes.totalCogs, 91500);
  assert.equal(wacRes.avgUnitCost, 6100);
});

test('ownership conversion turns farmer consignment stock into agency_owned stock and posts balanced GL entry', async () => {
  const repo = await setupSeededMemoryRepo();

  const consId = 'cons_conv_1';
  const consignment: ConsignmentReceipt = {
    id: consId,
    orgId: ORG_ID,
    receiptNo: 'CR-9001',
    date: '2026-12-01',
    time: '07:00',
    farmerId: 'frm_1',
    farmerName: 'الشيخ عبد الله الجهراني',
    brokerName: 'محمد عباد',
    branch: 'الفرع الرئيسي',
    center: 'الوكالة',
    warehouse: 'المخزن الرئيسي - الوكالة',
    item: 'بطاط',
    grade: 'أولى',
    packageType: 'سلة',
    packageCount: 40,
    soldCount: 0,
    remainingCount: 40,
    grossWeight: 900,
    netWeight: 880,
    unit: 'سلة',
    batchNo: 'B-CR-9001',
    notes: '',
    status: 'posted',
    isPosted: true,
    createdBy: 'user_admin',
  };
  await repo.upsert('consignments', consId, consignment as unknown as Record<string, unknown>);

  const convId = 'conv_1';
  await saveOwnershipConversion(
    {
      id: convId,
      orgId: ORG_ID,
      conversionNo: 'CONV-001',
      date: '2026-12-03',
      consignmentId: consId,
      consignmentRef: 'CR-9001',
      farmerId: 'frm_1',
      farmerName: 'الشيخ عبد الله الجهراني',
      warehouseId: 'wh_main',
      warehouseName: 'المخزن الرئيسي - الوكالة',
      productId: 'item_potato',
      itemName: 'بطاط',
      batchNo: 'B-CR-9001',
      unit: 'سلة',
      baseUnit: 'سلة',
      conversionFactor: 1,
      qty: 10,
      baseQty: 10,
      agreedUnitPrice: 6000,
      totalAmount: 60000,
      currencyCode: 'YER',
      exchangeRate: 1,
      paymentMode: 'credit_ap',
      notes: '',
      status: 'draft',
      isPosted: false,
      createdBy: 'user_admin',
    },
    true
  );

  await postOwnershipConversion(convId);

  const updatedCons = await repo.getById<ConsignmentReceipt>('consignments', consId);
  assert.equal(updatedCons?.soldCount, 10);
  assert.equal(updatedCons?.remainingCount, 30);

  const layers = await repo.listByOrg<InventoryCostLayer>('inventory_cost_layers', ORG_ID);
  assert.equal(layers.length, 1);
  assert.equal(layers[0].ownership, 'agency_owned');
  assert.equal(layers[0].remainingBaseQty, 10);
  assert.equal(layers[0].totalValueRemaining, 60000);

  const journals = await repo.listByOrg<JournalEntry>('journal_entries', ORG_ID);
  assert.equal(journals.length, 1);
  assert.equal(journals[0].sourceType, 'ownership_conversion');
  const bal = calculateJournalBalance(journals[0].lines, journals[0].exchangeRate);
  assert.equal(bal.isBalanced, true);
  assert.equal(bal.totalDebit, 60000);
});

test('inter-warehouse stock transfer and stock count post balanced inventory movements and GL variances', async () => {
  const repo = await setupSeededMemoryRepo();

  await repo.upsert('inventory_cost_layers', 'layer_seed_1', {
    id: 'layer_seed_1',
    orgId: ORG_ID,
    date: '2026-12-01',
    warehouseId: 'wh_main',
    warehouseName: 'المخزن الرئيسي - الوكالة',
    productId: 'item_potato',
    itemName: 'بطاط',
    ownership: 'agency_owned',
    batchNo: 'B-POT-1',
    sourceType: 'opening',
    sourceId: 'open_1',
    sourceRef: 'OPN-001',
    originalBaseQty: 20,
    remainingBaseQty: 20,
    unitCost: 5000,
    allocatedExtraCostPerUnit: 0,
    totalValueRemaining: 100000,
    currencyCode: 'YER',
    status: 'active',
    createdBy: 'user_admin',
  });
  await repo.upsert('inventory_movements', 'mov_open_1', {
    id: 'mov_open_1',
    orgId: ORG_ID,
    movementNo: 'OPN-001',
    date: '2026-12-01',
    type: 'receive',
    ownership: 'agency_owned',
    warehouse: 'المخزن الرئيسي - الوكالة',
    warehouseId: 'wh_main',
    batchNo: 'B-POT-1',
    item: 'بطاط',
    productId: 'item_potato',
    unit: 'سلة',
    baseUnit: 'سلة',
    conversionFactor: 1,
    qtyIn: 20,
    qtyOut: 0,
    baseQtyIn: 20,
    baseQtyOut: 0,
    unitCost: 5000,
    qualityStatus: 'available',
    costLayerId: 'layer_seed_1',
    status: 'posted',
    createdBy: 'user_admin',
  });
  await repo.upsert('journal_entries', 'je_open_1', {
    id: 'je_open_1',
    orgId: ORG_ID,
    entryNo: 'OPN-JE-1',
    date: '2026-12-01',
    type: 'opening',
    currencyCode: 'YER',
    exchangeRate: 1,
    description: 'رصيد افتتاحي مخزون تجاري',
    isPosted: true,
    status: 'posted',
    createdBy: 'user_admin',
    lines: [
      {
        id: 'jl_1',
        accountId: 'acc_1106',
        accountCode: '1106',
        accountName: 'مخزون البضائع التجارية',
        currencyCode: 'YER',
        exchangeRate: 1,
        debit: 100000,
        credit: 0,
        description: 'مخزون افتتاحي',
      },
      {
        id: 'jl_2',
        accountId: 'acc_3101',
        accountCode: '3101',
        accountName: 'رأس المال',
        currencyCode: 'YER',
        exchangeRate: 1,
        debit: 0,
        credit: 100000,
        description: 'مقابل افتتاحي',
      },
    ],
  });

  const trf: StockTransfer = {
    id: 'trf_1',
    orgId: ORG_ID,
    transferNo: 'TRF-001',
    date: '2026-12-02',
    fromWarehouseId: 'wh_main',
    fromWarehouseName: 'المخزن الرئيسي - الوكالة',
    toWarehouseId: 'wh_cold',
    toWarehouseName: 'مخزن التبريد المركزي',
    ownership: 'agency_owned',
    notes: '',
    lines: [
      {
        id: 'tl1',
        productId: 'item_potato',
        itemName: 'بطاط',
        unit: 'سلة',
        baseUnit: 'سلة',
        conversionFactor: 1,
        qty: 8,
        baseQty: 8,
        batchNo: 'B-POT-1',
        unitCost: 5000,
        totalCost: 40000,
      },
    ],
    status: 'draft',
    isPosted: false,
    createdBy: 'user_admin',
  };
  await saveStockTransfer(trf, true);
  await dispatchStockTransfer('trf_1');
  await receiveStockTransfer('trf_1');

  let movements = await repo.listByOrg<InventoryMovement>('inventory_movements', ORG_ID);
  let layers = await repo.listByOrg<InventoryCostLayer>('inventory_cost_layers', ORG_ID);
  let positions = computeWarehouseStockPositions({ movements, costLayers: layers });

  const mainPos = positions.find((p) => p.warehouseId === 'wh_main' && p.productId === 'item_potato');
  const coldPos = positions.find((p) => p.warehouseId === 'wh_cold' && p.productId === 'item_potato');
  assert.equal(mainPos?.physicalAvailableQty, 12);
  assert.equal(mainPos?.totalStockValue, 60000);
  assert.equal(coldPos?.physicalAvailableQty, 8);
  assert.equal(coldPos?.totalStockValue, 40000);

  const sc: StockCount = {
    id: 'sc_1',
    orgId: ORG_ID,
    countNo: 'SC-001',
    date: '2026-12-03',
    warehouseId: 'wh_main',
    warehouseName: 'المخزن الرئيسي - الوكالة',
    ownership: 'agency_owned',
    scopeNote: 'جرد دوري',
    notes: '',
    lines: [
      {
        id: 'scl1',
        productId: 'item_potato',
        itemName: 'بطاط',
        unit: 'سلة',
        baseUnit: 'سلة',
        conversionFactor: 1,
        batchNo: 'B-POT-1',
        bookQty: 12,
        countedQty: 10,
        varianceQty: -2,
        unitCost: 5000,
        varianceValue: -10000,
      },
    ],
    status: 'draft',
    isPosted: false,
    createdBy: 'user_admin',
  };
  await saveStockCount(sc, true);
  await postStockCount('sc_1');

  movements = await repo.listByOrg<InventoryMovement>('inventory_movements', ORG_ID);
  layers = await repo.listByOrg<InventoryCostLayer>('inventory_cost_layers', ORG_ID);
  const journals = await repo.listByOrg<JournalEntry>('journal_entries', ORG_ID);
  const chartAccounts = await repo.listByOrg('chart_accounts', ORG_ID);
  positions = computeWarehouseStockPositions({ movements, costLayers: layers });

  const postMain = positions.find((p) => p.warehouseId === 'wh_main' && p.productId === 'item_potato');
  assert.equal(postMain?.physicalAvailableQty, 10);

  const recon = computeInventoryGlReconciliation({
    stockPositions: positions,
    chartAccounts: chartAccounts as never,
    journalEntries: journals,
  });
  assert.equal(recon.ownedStockTotalValue, 90000);
  assert.equal(recon.glInventoryBalance, 90000);
  assert.equal(recon.isMatched, true);
});

test('RBAC helpers enforce cost hiding, profit hiding, discount limits, and branch/warehouse scoping', () => {
  const storekeeper: Partial<UserProfile> = {
    role: 'STOREKEEPER',
    allowedBranchIds: ['branch_main'],
    allowedWarehouseIds: ['wh_main'],
  };
  assert.equal(canViewInventoryCosts(storekeeper as UserProfile), false);
  assert.equal(canViewProfitReports(storekeeper as UserProfile), false);
  assert.equal(canAccessWarehouse(storekeeper as UserProfile, 'wh_main'), true);
  assert.equal(canAccessWarehouse(storekeeper as UserProfile, 'wh_cold'), false);
  assert.equal(canAccessBranch(storekeeper as UserProfile, 'branch_main'), true);
  assert.equal(canAccessBranch(storekeeper as UserProfile, 'branch_wholesale'), false);

  const customStorekeeper: Partial<UserProfile> = {
    role: 'STOREKEEPER',
    customPermissions: ['inventory.cost.view'],
  };
  assert.equal(canViewInventoryCosts(customStorekeeper as UserProfile), true);

  const salesClerkWithCap: Partial<UserProfile> = {
    role: 'SALES_CLERK',
    maxDiscountPercent: 4,
  };
  assert.equal(getEffectiveMaxDiscountPercent(salesClerkWithCap as UserProfile), 4);
  assert.equal(getEffectiveMaxDiscountPercent({ role: 'SALES_CLERK' }), 10);
  assert.equal(getEffectiveMaxDiscountPercent({ role: 'SYSTEM_ADMIN' }), 100);
});
