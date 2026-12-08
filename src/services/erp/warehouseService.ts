import { OperationType } from '../../lib/firebase';
import { getActiveRepository } from '../../repositories';
import {
  ChartAccount,
  ConsignmentReceipt,
  DocumentSequence,
  InventoryAdjustment,
  InventoryCostLayer,
  InventoryMovement,
  MeasureUnit,
  OwnershipConversion,
  ProduceItem,
  ProductUnitConversion,
  StockCount,
  StockReservation,
  StockTransfer,
  SystemSettings,
  Warehouse,
  WarehouseLocation,
} from '../../types/accounting';
import {
  CommercialJournalAccountMap,
  computeWarehouseStockPositions,
  computeOwnershipConversionPostingEntry,
  computeStockVariancePostingEntry,
  consumeCommercialStockCost,
  normalizeTextKey,
  resolveConversionFactor,
  toBaseQuantity,
} from '../../utils/commercialInventory';
import {
  calculateJournalBalance,
  generateId,
  generateUniqueDocCode,
  roundDecimal,
  roundMoney,
} from '../../utils/format';
import {
  assertCashboxOrCollectorForeignKey,
  assertForeignKey,
  assertNonNegativeDecimal,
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

async function resolveOptionalAccountOverride(
  orgId: string,
  accountId: string | undefined,
  fallbackCode: string,
  fallbackId: string,
  fallbackName: string
): Promise<{ id: string; code: string; name: string }> {
  const cleanId = accountId ? accountId.trim() : '';
  if (cleanId) {
    const acc = await getActiveRepository().getById<ChartAccount>('chart_accounts', cleanId);
    if (acc && acc.orgId === orgId && !acc.deletedAt && acc.isGroup !== true) {
      return { id: acc.id, code: acc.code, name: acc.name };
    }
  }
  return resolveTenantAccount(orgId, fallbackCode, fallbackId, fallbackName);
}

export async function resolveCommercialAccountMap(
  orgId: string,
  settings: SystemSettings,
  cashboxId?: string
): Promise<CommercialJournalAccountMap> {
  const [
    inventoryAcc,
    apAcc,
    grniAcc,
    arAcc,
    cashResolved,
    salesAcc,
    salesReturnAcc,
    cogsAcc,
    varianceAcc,
  ] = await Promise.all([
    resolveOptionalAccountOverride(
      orgId,
      settings.defaultCommercialInventoryAccountId,
      '1106',
      'acc_1106',
      'مخزون البضائع التجارية'
    ),
    resolveOptionalAccountOverride(
      orgId,
      settings.defaultCommercialApAccountId,
      '2103',
      'acc_2103',
      'ذمم الموردين التجاريين'
    ),
    resolveOptionalAccountOverride(
      orgId,
      settings.defaultGrniAccountId,
      '2104',
      'acc_2104',
      'بضاعة مستلمة غير مفوترة (GRNI)'
    ),
    resolveTenantAccount(orgId, '1102', 'acc_1102', 'ذمم العملاء والتجار'),
    resolveCashboxAccountingAccount(cashboxId, orgId, settings),
    resolveOptionalAccountOverride(
      orgId,
      settings.defaultCommercialSalesAccountId,
      '4103',
      'acc_4103',
      'مبيعات البضائع التجارية'
    ),
    resolveOptionalAccountOverride(
      orgId,
      settings.defaultSalesReturnAccountId,
      '4104',
      'acc_4104',
      'مردودات ومسموحات المبيعات التجارية'
    ),
    resolveOptionalAccountOverride(
      orgId,
      settings.defaultCogsAccountId,
      '5103',
      'acc_5103',
      'تكلفة البضاعة المباعة (COGS)'
    ),
    resolveOptionalAccountOverride(
      orgId,
      settings.defaultInventoryVarianceAccountId,
      '5104',
      'acc_5104',
      'فروقات الجرد وتلف المخزون'
    ),
  ]);

  return {
    inventoryAcc,
    apAcc,
    grniAcc,
    arAcc,
    cashAcc: cashResolved.account,
    salesAcc,
    salesReturnAcc,
    cogsAcc,
    varianceAcc,
  };
}

export async function generateNextSequenceNumber(
  docType: string,
  defaultPrefix: string,
  orgId?: string
): Promise<string> {
  const actor = getActorInfo();
  const tenantOrgId = orgId || getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  const seqId = `seq_${tenantOrgId}_${docType}`;
  const existing = await repo.getById<DocumentSequence>('document_sequences', seqId);

  const prefix = existing?.prefix || defaultPrefix;
  const padding = existing?.padding || 4;
  const nextNumber = existing ? Math.max(1, Number(existing.nextNumber) || 1) : 1;
  const formatted = `${prefix}-${String(nextNumber).padStart(padding, '0')}`;

  if (existing) {
    await repo.updateFields('document_sequences', seqId, {
      nextNumber: nextNumber + 1,
      updatedAt: repo.serverNow(),
    });
  } else {
    await repo.upsert(
      'document_sequences',
      seqId,
      stripUndefined({
        id: seqId,
        orgId: tenantOrgId,
        branchId: branchId || undefined,
        docType,
        prefix,
        nextNumber: nextNumber + 1,
        padding,
        fiscalYear: String(new Date().getFullYear()),
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: actor.uid,
        createdAt: repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
  }

  return formatted;
}

export async function saveWarehouse(wh: Warehouse, isNew: boolean) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    const existing = (await repo.getById<Record<string, unknown>>('warehouses', wh.id)) || {};
    if (existing.orgId && existing.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: المستودع لا ينتمي للشركة النشطة.');
    }
    await assertUniqueField('warehouses', tenantOrgId, 'code', wh.code, wh.id, 'كود المستودع');
    await assertUniqueField('warehouses', tenantOrgId, 'name', wh.name, wh.id, 'اسم المستودع');

    await repo.upsert(
      'warehouses',
      wh.id,
      stripUndefined({
        ...wh,
        orgId: tenantOrgId,
        branchId: (existing.branchId as string | undefined) || wh.branchId || branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: (existing.createdBy as string | undefined) || actor.uid,
        createdAt: existing.createdAt || repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: isNew ? 'CREATE_WAREHOUSE' : 'UPDATE_WAREHOUSE',
      entityType: 'warehouses',
      entityId: wh.id,
      summary: `${isNew ? 'إضافة' : 'تحديث'} مستودع ${wh.name} (${wh.code})`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `warehouses/${wh.id}`);
  }
}

export async function saveWarehouseLocation(loc: WarehouseLocation, isNew: boolean) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    const existing =
      (await repo.getById<Record<string, unknown>>('warehouse_locations', loc.id)) || {};
    if (existing.orgId && existing.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: الموقع لا ينتمي للشركة النشطة.');
    }
    const wh = (await assertForeignKey(
      'warehouses',
      loc.warehouseId,
      tenantOrgId,
      'المستودع'
    )) as unknown as Warehouse;
    await assertUniqueField(
      'warehouse_locations',
      tenantOrgId,
      'code',
      loc.code,
      loc.id,
      'كود الموقع المخزني'
    );

    await repo.upsert(
      'warehouse_locations',
      loc.id,
      stripUndefined({
        ...loc,
        warehouseName: wh.name || loc.warehouseName,
        orgId: tenantOrgId,
        branchId: (existing.branchId as string | undefined) || loc.branchId || branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: (existing.createdBy as string | undefined) || actor.uid,
        createdAt: existing.createdAt || repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: isNew ? 'CREATE_WAREHOUSE_LOCATION' : 'UPDATE_WAREHOUSE_LOCATION',
      entityType: 'warehouse_locations',
      entityId: loc.id,
      summary: `${isNew ? 'إضافة' : 'تحديث'} موقع مخزني ${loc.name} في ${wh.name}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `warehouse_locations/${loc.id}`);
  }
}

export async function saveProductUnitConversion(conv: ProductUnitConversion, isNew: boolean) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    const existing =
      (await repo.getById<Record<string, unknown>>('product_unit_conversions', conv.id)) || {};
    if (existing.orgId && existing.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: معامل التحويل لا ينتمي للشركة النشطة.');
    }
    const product = (await assertForeignKey(
      'produce_items',
      conv.productId,
      tenantOrgId,
      'الصنف'
    )) as unknown as ProduceItem;
    const factor = assertPositiveDecimal(conv.conversionFactor, 'معامل التحويل للوحدة الأساسية', 4);
    const displayName =
      conv.name && conv.name.trim()
        ? conv.name.trim()
        : `${product.name} - ${conv.unitName} (${factor} ${product.defaultUnit})`;

    await repo.upsert(
      'product_unit_conversions',
      conv.id,
      stripUndefined({
        ...conv,
        name: displayName,
        productName: product.name,
        baseUnitName: conv.baseUnitName || product.defaultUnit,
        conversionFactor: factor,
        orgId: tenantOrgId,
        branchId: (existing.branchId as string | undefined) || conv.branchId || branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: (existing.createdBy as string | undefined) || actor.uid,
        createdAt: existing.createdAt || repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: isNew ? 'CREATE_UNIT_CONVERSION' : 'UPDATE_UNIT_CONVERSION',
      entityType: 'product_unit_conversions',
      entityId: conv.id,
      summary: `${isNew ? 'إضافة' : 'تحديث'} تحويل وحدة للصنف ${product.name}: 1 ${conv.unitName} = ${factor} ${product.defaultUnit}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `product_unit_conversions/${conv.id}`);
  }
}

export async function createStockReservation(params: {
  warehouseId: string;
  productId: string;
  itemName: string;
  unit: string;
  qty: number;
  batchNo?: string;
  locationId?: string;
  sourceType: 'sales_order' | 'manual';
  sourceId: string;
  sourceRef: string;
  expiresAt?: string;
  notes?: string;
}) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  const qty = assertPositiveDecimal(params.qty, 'كمية الحجز', 4);

  const [wh, prod, conversions, units, movements, reservations, costLayers, settings] =
    await Promise.all([
      assertForeignKey('warehouses', params.warehouseId, tenantOrgId, 'المستودع') as Promise<
        Record<string, unknown>
      >,
      assertForeignKey('produce_items', params.productId, tenantOrgId, 'الصنف') as Promise<
        Record<string, unknown>
      >,
      repo.listByOrg<ProductUnitConversion>('product_unit_conversions', tenantOrgId),
      repo.listByOrg<MeasureUnit>('measure_units', tenantOrgId),
      repo.listByOrg<InventoryMovement>('inventory_movements', tenantOrgId),
      repo.listByOrg<StockReservation>('stock_reservations', tenantOrgId),
      repo.listByOrg<InventoryCostLayer>('inventory_cost_layers', tenantOrgId),
      getCompanySettingsForOrg(tenantOrgId),
    ]);

  const product = prod as unknown as ProduceItem;
  const warehouse = wh as unknown as Warehouse;
  const { factor } = resolveConversionFactor({
    productId: product.id,
    itemName: product.name,
    unitName: params.unit,
    defaultUnit: product.defaultUnit,
    conversions,
    measureUnits: units,
  });
  const baseQty = toBaseQuantity(qty, factor);

  const positions = computeWarehouseStockPositions({
    movements,
    reservations,
    warehouses: [warehouse],
    produceItems: [product],
    costLayers,
  });
  const availableToSell = positions
    .filter(
      (p) =>
        p.ownership === 'agency_owned' &&
        p.warehouseId === warehouse.id &&
        p.productId === product.id &&
        (!params.batchNo || !p.batchNo || p.batchNo === params.batchNo)
    )
    .reduce((s, p) => s + p.availableToSellQty, 0);

  if (!settings.allowNegativeCommercialStock && availableToSell + 0.0001 < baseQty) {
    throw new Error(
      `الرصيد المتاح للبيع من الصنف "${product.name}" في "${warehouse.name}" (${availableToSell} ${product.defaultUnit}) غير كافٍ لحجز (${baseQty} ${product.defaultUnit}).`
    );
  }

  const resId = generateId('res');
  const resNo = await generateNextSequenceNumber('stock_reservation', 'RES', tenantOrgId);
  const doc: StockReservation = {
    id: resId,
    reservationNo: resNo,
    date: new Date().toISOString().slice(0, 10),
    warehouseId: warehouse.id,
    warehouseName: warehouse.name,
    locationId: params.locationId,
    productId: product.id,
    itemName: product.name,
    ownership: 'agency_owned',
    batchNo: params.batchNo || '',
    unit: params.unit,
    conversionFactor: factor,
    reservedQty: qty,
    reservedBaseQty: baseQty,
    consumedBaseQty: 0,
    remainingBaseQty: baseQty,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    sourceRef: params.sourceRef,
    status: 'active',
    expiresAt: params.expiresAt,
    notes: params.notes,
    orgId: tenantOrgId,
    branchId: branchId || undefined,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdBy: actor.uid,
  };

  try {
    await repo.upsert(
      'stock_reservations',
      resId,
      stripUndefined({
        ...doc,
        createdAt: repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: 'CREATE_STOCK_RESERVATION',
      entityType: 'stock_reservations',
      entityId: resId,
      summary: `حجز مخزون تجاري ${resNo} لصالح ${params.sourceRef}: ${qty} ${params.unit} ${product.name}`,
      orgId: tenantOrgId,
    });
    return doc;
  } catch (err) {
    rethrowServiceError(err, OperationType.CREATE, `stock_reservations/${resId}`);
  }
}

export async function releaseStockReservation(reservationId: string, reason?: string) {
  const repo = getActiveRepository();
  const tenantOrgId = getActiveOrgId();
  const res = await repo.getById<StockReservation>('stock_reservations', reservationId);
  if (!res || res.orgId !== tenantOrgId || res.deletedAt) {
    throw new Error('سجل حجز المخزون غير موجود أو لا ينتمي للشركة النشطة.');
  }
  if (res.status === 'released' || res.status === 'consumed' || res.status === 'cancelled') {
    throw new Error('الحجز مغلق أو محرر مسبقاً.');
  }
  try {
    await repo.updateFields('stock_reservations', reservationId, {
      status: 'released',
      remainingBaseQty: 0,
      notes: reason ? `${res.notes || ''} [تحرير: ${reason}]`.trim() : res.notes,
      updatedAt: repo.serverNow(),
    });
    await recordAuditLog({
      action: 'RELEASE_STOCK_RESERVATION',
      entityType: 'stock_reservations',
      entityId: reservationId,
      summary: `تحرير حجز المخزون ${res.reservationNo} للصنف ${res.itemName}`,
      reason,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.UPDATE, `stock_reservations/${reservationId}`);
  }
}

export async function saveStockTransfer(transfer: StockTransfer, isNew: boolean) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    const existing =
      (await repo.getById<Record<string, unknown>>('stock_transfers', transfer.id)) || {};
    if (existing.orgId && existing.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: سند التحويل لا ينتمي للشركة النشطة.');
    }
    if (existing.status === 'in_transit' || existing.status === 'received') {
      throw new Error('لا يمكن تعديل سند تحويل تم إرساله أو استلامه.');
    }
    if (transfer.fromWarehouseId === transfer.toWarehouseId) {
      throw new Error('يجب أن يختلف المستودع المصدَر عنه عن المستودع المستلم.');
    }
    const [fromWh, toWh, conversions, units, items] = await Promise.all([
      assertForeignKey('warehouses', transfer.fromWarehouseId, tenantOrgId, 'المستودع المصدر'),
      assertForeignKey('warehouses', transfer.toWarehouseId, tenantOrgId, 'المستودع الهدف'),
      repo.listByOrg<ProductUnitConversion>('product_unit_conversions', tenantOrgId),
      repo.listByOrg<MeasureUnit>('measure_units', tenantOrgId),
      repo.listByOrg<ProduceItem>('produce_items', tenantOrgId),
    ]);
    await assertUniqueField(
      'stock_transfers',
      tenantOrgId,
      'transferNo',
      transfer.transferNo,
      transfer.id,
      'رقم سند التحويل'
    );

    const itemMap = new Map(items.filter((i) => !i.deletedAt).map((i) => [i.id, i]));
    const cleanLines = (transfer.lines || []).map((l) => {
      const prod = itemMap.get(l.productId);
      const { factor, baseUnit } = resolveConversionFactor({
        productId: l.productId,
        itemName: l.itemName,
        unitName: l.unit,
        defaultUnit: prod?.defaultUnit || l.baseUnit,
        conversions,
        measureUnits: units,
      });
      const qty = assertPositiveDecimal(l.qty, `كمية التحويل (${l.itemName})`, 4);
      const baseQty = toBaseQuantity(qty, factor);
      const unitCost = assertNonNegativeDecimal(l.unitCost, 'تكلفة الوحدة', 4);
      return {
        ...l,
        itemName: prod?.name || l.itemName,
        baseUnit,
        conversionFactor: l.conversionFactor > 0 ? l.conversionFactor : factor,
        qty,
        baseQty: l.conversionFactor > 0 ? toBaseQuantity(qty, l.conversionFactor) : baseQty,
        unitCost,
        totalCost: roundMoney(qty * unitCost),
      };
    });

    await repo.upsert(
      'stock_transfers',
      transfer.id,
      stripUndefined({
        ...transfer,
        fromWarehouseName: String(fromWh.name || transfer.fromWarehouseName),
        toWarehouseName: String(toWh.name || transfer.toWarehouseName),
        lines: cleanLines,
        status: 'draft',
        isPosted: false,
        orgId: tenantOrgId,
        branchId:
          (existing.branchId as string | undefined) || transfer.branchId || branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: (existing.createdBy as string | undefined) || actor.uid,
        createdAt: existing.createdAt || repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: isNew ? 'CREATE_STOCK_TRANSFER' : 'UPDATE_STOCK_TRANSFER',
      entityType: 'stock_transfers',
      entityId: transfer.id,
      summary: `${isNew ? 'إنشاء' : 'تحديث'} تحويل مخزني ${transfer.transferNo} من ${String(fromWh.name)} إلى ${String(toWh.name)}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `stock_transfers/${transfer.id}`);
  }
}

export async function dispatchStockTransfer(transferOrId: StockTransfer | string) {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  const id = typeof transferOrId === 'string' ? transferOrId : transferOrId.id;
  const fresh = await repo.getById<StockTransfer>('stock_transfers', id);
  const transfer = fresh || (typeof transferOrId === 'string' ? null : transferOrId);
  if (!transfer) throw new Error('سند التحويل غير موجود.');
  const tenantOrgId = transfer.orgId || getActiveOrgId();
  const branchId = transfer.branchId || getActiveBranchId();

  if (transfer.status !== 'draft') {
    throw new Error('يمكن إرسال التحويل المخزني من حالة المسودة فقط.');
  }
  if (!transfer.lines || transfer.lines.length === 0) {
    throw new Error('لا يحتوي سند التحويل على أي أصناف.');
  }

  const [warehouses, items, movements, reservations, costLayers, settings] = await Promise.all([
    repo.listByOrg<Warehouse>('warehouses', tenantOrgId),
    repo.listByOrg<ProduceItem>('produce_items', tenantOrgId),
    repo.listByOrg<InventoryMovement>('inventory_movements', tenantOrgId),
    repo.listByOrg<StockReservation>('stock_reservations', tenantOrgId),
    repo.listByOrg<InventoryCostLayer>('inventory_cost_layers', tenantOrgId),
    getCompanySettingsForOrg(tenantOrgId),
  ]);

  const positions = computeWarehouseStockPositions({
    movements,
    reservations,
    warehouses,
    produceItems: items,
    costLayers,
  });
  const itemMap = new Map(items.filter((i) => !i.deletedAt).map((i) => [i.id, i]));
  const uow = repo.createUnitOfWork();
  const updatedLines = [];
  const workingLayers = costLayers.map((l) => ({ ...l }));

  for (const line of transfer.lines) {
    const prod = itemMap.get(line.productId);
    const matchingPositions = positions.filter(
      (p) =>
        p.ownership === transfer.ownership &&
        p.warehouseId === transfer.fromWarehouseId &&
        (p.productId === line.productId ||
          normalizeTextKey(p.itemName) === normalizeTextKey(line.itemName)) &&
        (!line.batchNo || !p.batchNo || p.batchNo === line.batchNo)
    );
    const availableBase = matchingPositions.reduce((s, p) => s + p.availableToSellQty, 0);
    const physicalBase = matchingPositions.reduce((s, p) => s + p.physicalAvailableQty, 0);
    const currentValue = matchingPositions.reduce((s, p) => s + p.totalStockValue, 0);

    if (!settings.allowNegativeCommercialStock && availableBase + 0.0001 < line.baseQty) {
      throw new Error(
        `الرصيد المتاح للصنف "${line.itemName}" في "${transfer.fromWarehouseName}" (${availableBase} ${line.baseUnit}) أقل من الكمية المطلوبة للتحويل (${line.baseQty} ${line.baseUnit}).`
      );
    }

    let baseUnitCost = line.unitCost > 0 && line.conversionFactor > 0
      ? roundDecimal(line.unitCost / line.conversionFactor, 4)
      : roundDecimal(Number(prod?.defaultPurchasePrice) || 0, 4);
    let totalCost = roundMoney(line.baseQty * baseUnitCost);

    if (transfer.ownership === 'agency_owned') {
      const bucketLayers = workingLayers.filter(
        (l) =>
          !l.deletedAt &&
          l.status === 'active' &&
          l.remainingBaseQty > 0 &&
          l.warehouseId === transfer.fromWarehouseId &&
          l.productId === line.productId &&
          (!line.batchNo || !l.batchNo || l.batchNo === line.batchNo)
      );
      const method = prod?.valuationMethod || settings.defaultInventoryValuationMethod || 'moving_avg';
      const consumption = consumeCommercialStockCost({
        valuationMethod: method,
        currentPhysicalQty: physicalBase,
        currentStockValue: currentValue,
        costLayers: bucketLayers,
        consumeBaseQty: line.baseQty,
        fallbackUnitCost: baseUnitCost,
      });
      totalCost = consumption.totalCogs;
      baseUnitCost = consumption.avgUnitCost;

      for (const cl of consumption.consumedLayers) {
        const target = workingLayers.find((x) => x.id === cl.layerId);
        if (target) {
          target.remainingBaseQty = cl.remainingBaseQty;
          target.totalValueRemaining = roundMoney(
            Math.max(0, cl.remainingBaseQty * cl.unitCost)
          );
          target.status = cl.remainingBaseQty <= 0.0001 ? 'exhausted' : 'active';
          uow.update('inventory_cost_layers', target.id, {
            remainingBaseQty: target.remainingBaseQty,
            totalValueRemaining: target.totalValueRemaining,
            status: target.status,
            updatedAt: repo.serverNow(),
          });
        }
      }
    }

    const txUnitCost = roundDecimal(baseUnitCost * (line.conversionFactor || 1), 4);
    updatedLines.push({
      ...line,
      unitCost: txUnitCost,
      totalCost,
    });

    const movOutId = generateId('mov');
    const movOut: InventoryMovement = {
      id: movOutId,
      movementNo: `TRF-OUT-${transfer.transferNo}-${line.id.slice(-4)}`,
      date: transfer.date,
      type: 'transfer',
      ownership: transfer.ownership,
      warehouse: transfer.fromWarehouseName,
      warehouseId: transfer.fromWarehouseId,
      locationId: line.fromLocationId,
      targetWarehouse: transfer.toWarehouseName,
      targetWarehouseId: transfer.toWarehouseId,
      targetLocationId: line.toLocationId,
      batchNo: line.batchNo || '',
      item: line.itemName,
      productId: line.productId,
      unit: line.unit,
      baseUnit: line.baseUnit,
      conversionFactor: line.conversionFactor,
      qtyIn: 0,
      qtyOut: line.qty,
      baseQtyIn: 0,
      baseQtyOut: line.baseQty,
      unitCost: txUnitCost,
      cogsAmount: transfer.ownership === 'agency_owned' ? totalCost : 0,
      qualityStatus: 'available',
      sourceType: 'transfer',
      sourceId: transfer.id,
      sourceRef: transfer.transferNo,
      notes: `صرف تحويل مخزني #${transfer.transferNo} إلى ${transfer.toWarehouseName}`,
      status: 'posted',
      orgId: tenantOrgId,
      branchId: branchId || undefined,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdBy: actor.uid,
    };
    uow.set(
      'inventory_movements',
      movOutId,
      stripUndefined({ ...movOut, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
    );
  }

  uow.update('stock_transfers', transfer.id, {
    lines: updatedLines,
    status: 'in_transit',
    updatedAt: repo.serverNow(),
  });

  try {
    await uow.commit();
    await recordAuditLog({
      action: 'DISPATCH_STOCK_TRANSFER',
      entityType: 'stock_transfers',
      entityId: transfer.id,
      summary: `إرسال تحويل مخزني ${transfer.transferNo} (في الطريق إلى ${transfer.toWarehouseName})`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `stock_transfers/${transfer.id}`);
  }
}

export async function receiveStockTransfer(transferOrId: StockTransfer | string) {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  const id = typeof transferOrId === 'string' ? transferOrId : transferOrId.id;
  let fresh = await repo.getById<StockTransfer>('stock_transfers', id);
  let transfer = fresh || (typeof transferOrId === 'string' ? null : transferOrId);
  if (!transfer) throw new Error('سند التحويل غير موجود.');

  if (transfer.status === 'draft') {
    await dispatchStockTransfer(transfer.id);
    fresh = await repo.getById<StockTransfer>('stock_transfers', id);
    if (!fresh) throw new Error('تعذر تحميل سند التحويل بعد الإرسال.');
    transfer = fresh;
  }

  if (transfer.status !== 'in_transit') {
    throw new Error('يمكن استلام التحويل المخزني من حالة "في الطريق" أو "مسودة" فقط.');
  }

  const tenantOrgId = transfer.orgId || getActiveOrgId();
  const branchId = transfer.branchId || getActiveBranchId();
  const comp = await repo.getById<{ defaultCurrencyCode?: string }>('companies', tenantOrgId);
  const currencyCode = comp?.defaultCurrencyCode || 'YER';
  const uow = repo.createUnitOfWork();

  for (const line of transfer.lines) {
    const baseUnitCost =
      line.baseQty > 0 ? roundDecimal(line.totalCost / line.baseQty, 4) : 0;
    let layerId: string | undefined;

    if (transfer.ownership === 'agency_owned') {
      layerId = generateId('layer');
      const layer: InventoryCostLayer = {
        id: layerId,
        date: transfer.date,
        warehouseId: transfer.toWarehouseId,
        warehouseName: transfer.toWarehouseName,
        locationId: line.toLocationId,
        productId: line.productId,
        itemName: line.itemName,
        ownership: 'agency_owned',
        batchNo: line.batchNo || '',
        sourceType: 'transfer',
        sourceId: transfer.id,
        sourceRef: transfer.transferNo,
        originalBaseQty: line.baseQty,
        remainingBaseQty: line.baseQty,
        unitCost: baseUnitCost,
        allocatedExtraCostPerUnit: 0,
        totalValueRemaining: roundMoney(line.totalCost),
        currencyCode,
        status: 'active',
        orgId: tenantOrgId,
        branchId: branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: actor.uid,
      };
      uow.set(
        'inventory_cost_layers',
        layerId,
        stripUndefined({ ...layer, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
      );
    }

    const movInId = generateId('mov');
    const movIn: InventoryMovement = {
      id: movInId,
      movementNo: `TRF-IN-${transfer.transferNo}-${line.id.slice(-4)}`,
      date: transfer.date,
      type: 'transfer',
      ownership: transfer.ownership,
      warehouse: transfer.toWarehouseName,
      warehouseId: transfer.toWarehouseId,
      locationId: line.toLocationId,
      batchNo: line.batchNo || '',
      item: line.itemName,
      productId: line.productId,
      unit: line.unit,
      baseUnit: line.baseUnit,
      conversionFactor: line.conversionFactor,
      qtyIn: line.qty,
      qtyOut: 0,
      baseQtyIn: line.baseQty,
      baseQtyOut: 0,
      unitCost: line.unitCost,
      qualityStatus: 'available',
      costLayerId: layerId,
      sourceType: 'transfer',
      sourceId: transfer.id,
      sourceRef: transfer.transferNo,
      notes: `استلام تحويل مخزني #${transfer.transferNo} من ${transfer.fromWarehouseName}`,
      status: 'posted',
      orgId: tenantOrgId,
      branchId: branchId || undefined,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdBy: actor.uid,
    };
    uow.set(
      'inventory_movements',
      movInId,
      stripUndefined({ ...movIn, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
    );
  }

  uow.update('stock_transfers', transfer.id, {
    status: 'received',
    isPosted: true,
    updatedAt: repo.serverNow(),
  });

  try {
    await uow.commit();
    await recordAuditLog({
      action: 'RECEIVE_STOCK_TRANSFER',
      entityType: 'stock_transfers',
      entityId: transfer.id,
      summary: `اعتماد استلام التحويل المخزني ${transfer.transferNo} في ${transfer.toWarehouseName}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `stock_transfers/${transfer.id}`);
  }
}

export async function saveStockCount(count: StockCount, isNew: boolean) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    const existing =
      (await repo.getById<Record<string, unknown>>('stock_counts', count.id)) || {};
    if (existing.orgId && existing.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: مستند الجرد لا ينتمي للشركة النشطة.');
    }
    if (existing.status === 'posted' || existing.status === 'cancelled') {
      throw new Error('لا يمكن تعديل جرد مخزني مرحّل أو ملغى.');
    }
    const [wh, warehouses, items, movements, reservations, costLayers, conversions, units] =
      await Promise.all([
        assertForeignKey('warehouses', count.warehouseId, tenantOrgId, 'المستودع'),
        repo.listByOrg<Warehouse>('warehouses', tenantOrgId),
        repo.listByOrg<ProduceItem>('produce_items', tenantOrgId),
        repo.listByOrg<InventoryMovement>('inventory_movements', tenantOrgId),
        repo.listByOrg<StockReservation>('stock_reservations', tenantOrgId),
        repo.listByOrg<InventoryCostLayer>('inventory_cost_layers', tenantOrgId),
        repo.listByOrg<ProductUnitConversion>('product_unit_conversions', tenantOrgId),
        repo.listByOrg<MeasureUnit>('measure_units', tenantOrgId),
      ]);
    await assertUniqueField(
      'stock_counts',
      tenantOrgId,
      'countNo',
      count.countNo,
      count.id,
      'رقم محضر الجرد'
    );

    const positions = computeWarehouseStockPositions({
      movements,
      reservations,
      warehouses,
      produceItems: items,
      costLayers,
    });
    const itemMap = new Map(items.filter((i) => !i.deletedAt).map((i) => [i.id, i]));

    const lines = (count.lines || []).map((l) => {
      const prod = itemMap.get(l.productId);
      const { factor, baseUnit } = resolveConversionFactor({
        productId: l.productId,
        itemName: l.itemName,
        unitName: l.unit,
        defaultUnit: prod?.defaultUnit || l.baseUnit,
        conversions,
        measureUnits: units,
      });
      const usedFactor = l.conversionFactor > 0 ? l.conversionFactor : factor;
      const matching = positions.filter(
        (p) =>
          p.ownership === count.ownership &&
          p.warehouseId === count.warehouseId &&
          p.productId === l.productId &&
          (!l.batchNo || !p.batchNo || p.batchNo === l.batchNo)
      );
      const bookBaseQty = matching.reduce((s, p) => s + p.physicalAvailableQty, 0);
      const bookQty = roundDecimal(bookBaseQty / usedFactor, 4);
      const countedQty = assertNonNegativeDecimal(l.countedQty, `الكمية الفعلية (${l.itemName})`, 4);
      const varianceQty = roundDecimal(countedQty - bookQty, 4);
      const avgBaseCost =
        matching.length > 0 && matching[0].avgUnitCost > 0
          ? matching[0].avgUnitCost
          : Number(prod?.defaultPurchasePrice) || 0;
      const unitCost =
        count.ownership === 'agency_owned'
          ? roundDecimal(l.unitCost > 0 ? l.unitCost : avgBaseCost * usedFactor, 4)
          : 0;
      const varianceValue =
        count.ownership === 'agency_owned' ? roundMoney(varianceQty * unitCost) : 0;

      return {
        ...l,
        itemName: prod?.name || l.itemName,
        baseUnit,
        conversionFactor: usedFactor,
        bookQty,
        countedQty,
        varianceQty,
        unitCost,
        varianceValue,
      };
    });

    await repo.upsert(
      'stock_counts',
      count.id,
      stripUndefined({
        ...count,
        warehouseName: String(wh.name || count.warehouseName),
        lines,
        isPosted: false,
        status: count.status === 'counted' || count.status === 'approved' ? count.status : 'draft',
        orgId: tenantOrgId,
        branchId:
          (existing.branchId as string | undefined) || count.branchId || branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: (existing.createdBy as string | undefined) || actor.uid,
        createdAt: existing.createdAt || repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: isNew ? 'CREATE_STOCK_COUNT' : 'UPDATE_STOCK_COUNT',
      entityType: 'stock_counts',
      entityId: count.id,
      summary: `${isNew ? 'إنشاء' : 'تحديث'} محضر جرد ${count.countNo} - ${String(wh.name)}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `stock_counts/${count.id}`);
  }
}

export async function postStockCount(countOrId: StockCount | string) {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  const id = typeof countOrId === 'string' ? countOrId : countOrId.id;
  const fresh = await repo.getById<StockCount>('stock_counts', id);
  const count = fresh || (typeof countOrId === 'string' ? null : countOrId);
  if (!count) throw new Error('محضر الجرد غير موجود.');
  if (count.isPosted || count.status === 'posted') {
    throw new Error('محضر الجرد مرحّل مسبقاً.');
  }

  const tenantOrgId = count.orgId || getActiveOrgId();
  const branchId = count.branchId || getActiveBranchId();
  const [comp, settings, items, costLayers, warehouses, movements, reservations] =
    await Promise.all([
      repo.getById<{ defaultCurrencyCode?: string }>('companies', tenantOrgId),
      getCompanySettingsForOrg(tenantOrgId),
      repo.listByOrg<ProduceItem>('produce_items', tenantOrgId),
      repo.listByOrg<InventoryCostLayer>('inventory_cost_layers', tenantOrgId),
      repo.listByOrg<Warehouse>('warehouses', tenantOrgId),
      repo.listByOrg<InventoryMovement>('inventory_movements', tenantOrgId),
      repo.listByOrg<StockReservation>('stock_reservations', tenantOrgId),
    ]);
  const currencyCode = comp?.defaultCurrencyCode || 'YER';
  const accounts = await resolveCommercialAccountMap(tenantOrgId, settings);
  const itemMap = new Map(items.filter((i) => !i.deletedAt).map((i) => [i.id, i]));
  const positions = computeWarehouseStockPositions({
    movements,
    reservations,
    warehouses,
    produceItems: items,
    costLayers,
  });

  const uow = repo.createUnitOfWork();
  const workingLayers = costLayers.map((l) => ({ ...l }));
  let netSurplusValue = 0;
  let netShortageValue = 0;

  for (const line of count.lines) {
    const variance = roundDecimal(line.varianceQty, 4);
    if (Math.abs(variance) <= 0.0001) continue;
    const factor = line.conversionFactor > 0 ? line.conversionFactor : 1;
    const absQty = Math.abs(variance);
    const absBaseQty = toBaseQuantity(absQty, factor);
    const prod = itemMap.get(line.productId);
    const baseUnitCost =
      count.ownership === 'agency_owned'
        ? roundDecimal(
            line.unitCost > 0
              ? line.unitCost / factor
              : Number(prod?.defaultPurchasePrice) || 0,
            4
          )
        : 0;

    let layerId: string | undefined;
    let absCostTotal = count.ownership === 'agency_owned' ? roundMoney(absBaseQty * baseUnitCost) : 0;

    if (variance > 0) {
      if (count.ownership === 'agency_owned') {
        layerId = generateId('layer');
        const layer: InventoryCostLayer = {
          id: layerId,
          date: count.date,
          warehouseId: count.warehouseId,
          warehouseName: count.warehouseName,
          locationId: line.locationId,
          productId: line.productId,
          itemName: line.itemName,
          ownership: 'agency_owned',
          batchNo: line.batchNo || '',
          sourceType: 'adjustment',
          sourceId: count.id,
          sourceRef: count.countNo,
          originalBaseQty: absBaseQty,
          remainingBaseQty: absBaseQty,
          unitCost: baseUnitCost,
          allocatedExtraCostPerUnit: 0,
          totalValueRemaining: absCostTotal,
          currencyCode,
          status: 'active',
          orgId: tenantOrgId,
          branchId: branchId || undefined,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          createdBy: actor.uid,
        };
        uow.set(
          'inventory_cost_layers',
          layerId,
          stripUndefined({ ...layer, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
        );
        netSurplusValue = roundMoney(netSurplusValue + absCostTotal);
      }
    } else if (count.ownership === 'agency_owned') {
      const matching = positions.filter(
        (p) =>
          p.ownership === 'agency_owned' &&
          p.warehouseId === count.warehouseId &&
          p.productId === line.productId &&
          (!line.batchNo || !p.batchNo || p.batchNo === line.batchNo)
      );
      const physicalBase = matching.reduce((s, p) => s + p.physicalAvailableQty, 0);
      const currentVal = matching.reduce((s, p) => s + p.totalStockValue, 0);
      const bucketLayers = workingLayers.filter(
        (l) =>
          !l.deletedAt &&
          l.status === 'active' &&
          l.remainingBaseQty > 0 &&
          l.warehouseId === count.warehouseId &&
          l.productId === line.productId &&
          (!line.batchNo || !l.batchNo || l.batchNo === line.batchNo)
      );
      const method = prod?.valuationMethod || settings.defaultInventoryValuationMethod || 'moving_avg';
      const consumption = consumeCommercialStockCost({
        valuationMethod: method,
        currentPhysicalQty: physicalBase,
        currentStockValue: currentVal,
        costLayers: bucketLayers,
        consumeBaseQty: absBaseQty,
        fallbackUnitCost: baseUnitCost,
      });
      absCostTotal = consumption.totalCogs;
      netShortageValue = roundMoney(netShortageValue + absCostTotal);
      for (const cl of consumption.consumedLayers) {
        const target = workingLayers.find((x) => x.id === cl.layerId);
        if (target) {
          target.remainingBaseQty = cl.remainingBaseQty;
          target.totalValueRemaining = roundMoney(Math.max(0, cl.remainingBaseQty * cl.unitCost));
          target.status = cl.remainingBaseQty <= 0.0001 ? 'exhausted' : 'active';
          uow.update('inventory_cost_layers', target.id, {
            remainingBaseQty: target.remainingBaseQty,
            totalValueRemaining: target.totalValueRemaining,
            status: target.status,
            updatedAt: repo.serverNow(),
          });
        }
      }
    }

    const movId = generateId('mov');
    const mov: InventoryMovement = {
      id: movId,
      movementNo: `CNT-${count.countNo}-${line.id.slice(-4)}`,
      date: count.date,
      type: 'stocktake',
      ownership: count.ownership,
      warehouse: count.warehouseName,
      warehouseId: count.warehouseId,
      locationId: line.locationId,
      batchNo: line.batchNo || '',
      item: line.itemName,
      productId: line.productId,
      unit: line.unit,
      baseUnit: line.baseUnit,
      conversionFactor: factor,
      qtyIn: variance > 0 ? absQty : 0,
      qtyOut: variance < 0 ? absQty : 0,
      baseQtyIn: variance > 0 ? absBaseQty : 0,
      baseQtyOut: variance < 0 ? absBaseQty : 0,
      unitCost: roundDecimal(
        count.ownership === 'agency_owned' && absQty > 0 ? absCostTotal / absQty : 0,
        4
      ),
      cogsAmount: variance < 0 && count.ownership === 'agency_owned' ? absCostTotal : 0,
      qualityStatus: 'available',
      costLayerId: layerId,
      sourceType: 'stock_count',
      sourceId: count.id,
      sourceRef: count.countNo,
      notes: `تسوية جرد #${count.countNo} (${variance > 0 ? 'فائض' : 'عجز'} ${absQty} ${line.unit})`,
      status: 'posted',
      orgId: tenantOrgId,
      branchId: branchId || undefined,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdBy: actor.uid,
    };
    uow.set(
      'inventory_movements',
      movId,
      stripUndefined({ ...mov, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
    );
  }

  let journalEntryId: string | undefined;
  if (count.ownership === 'agency_owned') {
    const je = computeStockVariancePostingEntry({
      sourceType: 'inventory_count',
      sourceId: count.id,
      docNo: count.countNo,
      date: count.date,
      orgId: tenantOrgId,
      branchId: branchId || undefined,
      currencyCode,
      netSurplusValue,
      netShortageValue,
      description: `قيد فروقات الجرد المخزني #${count.countNo} - ${count.warehouseName}`,
      accounts,
      createdBy: actor.uid,
    });
    if (je) {
      const bal = calculateJournalBalance(je.lines, je.exchangeRate);
      if (!bal.isBalanced) {
        throw new Error(`قيد فروقات الجرد غير متوازن (الفرق: ${bal.diff}).`);
      }
      journalEntryId = je.id;
      uow.set(
        'journal_entries',
        je.id,
        stripUndefined({ ...je, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
      );
    }
  }

  uow.update('stock_counts', count.id, {
    status: 'posted',
    isPosted: true,
    journalEntryId,
    updatedAt: repo.serverNow(),
  });

  try {
    await uow.commit();
    await recordAuditLog({
      action: 'POST_STOCK_COUNT',
      entityType: 'stock_counts',
      entityId: count.id,
      summary: `اعتماد وترحيل محضر الجرد ${count.countNo} (${count.warehouseName})`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `stock_counts/${count.id}`);
  }
}

export async function saveInventoryAdjustment(adj: InventoryAdjustment, isNew: boolean) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    const existing =
      (await repo.getById<Record<string, unknown>>('inventory_adjustments', adj.id)) || {};
    if (existing.orgId && existing.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: مستند التسوية لا ينتمي للشركة النشطة.');
    }
    if (existing.status === 'posted' || existing.status === 'reversed') {
      throw new Error('لا يمكن تعديل تسوية مخزنية مرحّلة.');
    }
    const [wh, items, conversions, units] = await Promise.all([
      assertForeignKey('warehouses', adj.warehouseId, tenantOrgId, 'المستودع'),
      repo.listByOrg<ProduceItem>('produce_items', tenantOrgId),
      repo.listByOrg<ProductUnitConversion>('product_unit_conversions', tenantOrgId),
      repo.listByOrg<MeasureUnit>('measure_units', tenantOrgId),
    ]);
    await assertUniqueField(
      'inventory_adjustments',
      tenantOrgId,
      'adjustmentNo',
      adj.adjustmentNo,
      adj.id,
      'رقم التسوية المخزنية'
    );

    const itemMap = new Map(items.filter((i) => !i.deletedAt).map((i) => [i.id, i]));
    const cleanLines = (adj.lines || []).map((l) => {
      const prod = itemMap.get(l.productId);
      const { factor, baseUnit } = resolveConversionFactor({
        productId: l.productId,
        itemName: l.itemName,
        unitName: l.unit,
        defaultUnit: prod?.defaultUnit || l.baseUnit,
        conversions,
        measureUnits: units,
      });
      const usedFactor = l.conversionFactor > 0 ? l.conversionFactor : factor;
      const qty = assertPositiveDecimal(l.qty, `كمية التسوية (${l.itemName})`, 4);
      const baseQty = toBaseQuantity(qty, usedFactor);
      const unitCost =
        adj.ownership === 'agency_owned'
          ? assertNonNegativeDecimal(l.unitCost, 'تكلفة الوحدة', 4)
          : 0;
      return {
        ...l,
        itemName: prod?.name || l.itemName,
        baseUnit,
        conversionFactor: usedFactor,
        qty,
        baseQty,
        unitCost,
        totalCost: roundMoney(qty * unitCost),
      };
    });

    await repo.upsert(
      'inventory_adjustments',
      adj.id,
      stripUndefined({
        ...adj,
        warehouseName: String(wh.name || adj.warehouseName),
        lines: cleanLines,
        isPosted: false,
        status: adj.status === 'approved' ? 'approved' : 'draft',
        orgId: tenantOrgId,
        branchId:
          (existing.branchId as string | undefined) || adj.branchId || branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: (existing.createdBy as string | undefined) || actor.uid,
        createdAt: existing.createdAt || repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: isNew ? 'CREATE_INVENTORY_ADJUSTMENT' : 'UPDATE_INVENTORY_ADJUSTMENT',
      entityType: 'inventory_adjustments',
      entityId: adj.id,
      summary: `${isNew ? 'إنشاء' : 'تحديث'} تسوية مخزنية ${adj.adjustmentNo} (${adj.adjustmentKind})`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `inventory_adjustments/${adj.id}`);
  }
}

export async function postInventoryAdjustment(adjOrId: InventoryAdjustment | string) {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  const id = typeof adjOrId === 'string' ? adjOrId : adjOrId.id;
  const fresh = await repo.getById<InventoryAdjustment>('inventory_adjustments', id);
  const adj = fresh || (typeof adjOrId === 'string' ? null : adjOrId);
  if (!adj) throw new Error('مستند التسوية غير موجود.');
  if (adj.isPosted || adj.status === 'posted') {
    throw new Error('مستند التسوية مرحّل مسبقاً.');
  }
  if (!adj.lines || adj.lines.length === 0) {
    throw new Error('لا يحتوي مستند التسوية على أي سطور.');
  }

  const tenantOrgId = adj.orgId || getActiveOrgId();
  const branchId = adj.branchId || getActiveBranchId();
  const [comp, settings, items, warehouses, movements, reservations, costLayers] = await Promise.all([
    repo.getById<{ defaultCurrencyCode?: string }>('companies', tenantOrgId),
    getCompanySettingsForOrg(tenantOrgId),
    repo.listByOrg<ProduceItem>('produce_items', tenantOrgId),
    repo.listByOrg<Warehouse>('warehouses', tenantOrgId),
    repo.listByOrg<InventoryMovement>('inventory_movements', tenantOrgId),
    repo.listByOrg<StockReservation>('stock_reservations', tenantOrgId),
    repo.listByOrg<InventoryCostLayer>('inventory_cost_layers', tenantOrgId),
  ]);
  const currencyCode = comp?.defaultCurrencyCode || 'YER';
  const accounts = await resolveCommercialAccountMap(tenantOrgId, settings);
  const openingEquityAcc = await resolveTenantAccount(
    tenantOrgId,
    '3102',
    'acc_3102',
    'الأرصدة الافتتاحية وأرصدة بداية المدة'
  );
  const isInbound = adj.adjustmentKind === 'surplus' || adj.adjustmentKind === 'opening_balance';
  const isDamage = adj.adjustmentKind === 'damage' || adj.adjustmentKind === 'expiry';
  const itemMap = new Map(items.filter((i) => !i.deletedAt).map((i) => [i.id, i]));
  const positions = computeWarehouseStockPositions({
    movements,
    reservations,
    warehouses,
    produceItems: items,
    costLayers,
  });

  const uow = repo.createUnitOfWork();
  const workingLayers = costLayers.map((l) => ({ ...l }));
  let netSurplusValue = 0;
  let netShortageValue = 0;

  for (const line of adj.lines) {
    const prod = itemMap.get(line.productId);
    const factor = line.conversionFactor > 0 ? line.conversionFactor : 1;
    const baseUnitCost =
      adj.ownership === 'agency_owned'
        ? roundDecimal(
            line.unitCost > 0 ? line.unitCost / factor : Number(prod?.defaultPurchasePrice) || 0,
            4
          )
        : 0;
    let totalLineCost =
      adj.ownership === 'agency_owned' ? roundMoney(line.baseQty * baseUnitCost) : 0;
    let layerId: string | undefined;

    if (isInbound) {
      if (adj.ownership === 'agency_owned') {
        layerId = generateId('layer');
        const layer: InventoryCostLayer = {
          id: layerId,
          date: adj.date,
          warehouseId: adj.warehouseId,
          warehouseName: adj.warehouseName,
          locationId: line.locationId,
          productId: line.productId,
          itemName: line.itemName,
          ownership: 'agency_owned',
          batchNo: line.batchNo || '',
          sourceType: adj.adjustmentKind === 'opening_balance' ? 'opening' : 'adjustment',
          sourceId: adj.id,
          sourceRef: adj.adjustmentNo,
          originalBaseQty: line.baseQty,
          remainingBaseQty: line.baseQty,
          unitCost: baseUnitCost,
          allocatedExtraCostPerUnit: 0,
          totalValueRemaining: totalLineCost,
          currencyCode,
          status: 'active',
          orgId: tenantOrgId,
          branchId: branchId || undefined,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          createdBy: actor.uid,
        };
        uow.set(
          'inventory_cost_layers',
          layerId,
          stripUndefined({ ...layer, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
        );
        netSurplusValue = roundMoney(netSurplusValue + totalLineCost);
      }
    } else {
      const matching = positions.filter(
        (p) =>
          p.ownership === adj.ownership &&
          p.warehouseId === adj.warehouseId &&
          p.productId === line.productId &&
          (!line.batchNo || !p.batchNo || p.batchNo === line.batchNo)
      );
      const availableBase = matching.reduce((s, p) => s + p.availableToSellQty, 0);
      const physicalBase = matching.reduce((s, p) => s + p.physicalAvailableQty, 0);
      const currentVal = matching.reduce((s, p) => s + p.totalStockValue, 0);
      if (
        adj.ownership === 'agency_owned' &&
        !settings.allowNegativeCommercialStock &&
        availableBase + 0.0001 < line.baseQty
      ) {
        throw new Error(
          `الرصيد المتاح للصنف "${line.itemName}" في "${adj.warehouseName}" (${availableBase} ${line.baseUnit}) غير كافٍ لتنفيذ التسوية/التلف (${line.baseQty} ${line.baseUnit}).`
        );
      }

      if (adj.ownership === 'agency_owned') {
        const bucketLayers = workingLayers.filter(
          (l) =>
            !l.deletedAt &&
            l.status === 'active' &&
            l.remainingBaseQty > 0 &&
            l.warehouseId === adj.warehouseId &&
            l.productId === line.productId &&
            (!line.batchNo || !l.batchNo || l.batchNo === line.batchNo)
        );
        const method = prod?.valuationMethod || settings.defaultInventoryValuationMethod || 'moving_avg';
        const consumption = consumeCommercialStockCost({
          valuationMethod: method,
          currentPhysicalQty: physicalBase,
          currentStockValue: currentVal,
          costLayers: bucketLayers,
          consumeBaseQty: line.baseQty,
          fallbackUnitCost: baseUnitCost,
        });
        totalLineCost = consumption.totalCogs;
        netShortageValue = roundMoney(netShortageValue + totalLineCost);
        for (const cl of consumption.consumedLayers) {
          const target = workingLayers.find((x) => x.id === cl.layerId);
          if (target) {
            target.remainingBaseQty = cl.remainingBaseQty;
            target.totalValueRemaining = roundMoney(Math.max(0, cl.remainingBaseQty * cl.unitCost));
            target.status = cl.remainingBaseQty <= 0.0001 ? 'exhausted' : 'active';
            uow.update('inventory_cost_layers', target.id, {
              remainingBaseQty: target.remainingBaseQty,
              totalValueRemaining: target.totalValueRemaining,
              status: target.status,
              updatedAt: repo.serverNow(),
            });
          }
        }
      }
    }

    const movId = generateId('mov');
    const mov: InventoryMovement = {
      id: movId,
      movementNo: `ADJ-${adj.adjustmentNo}-${line.id.slice(-4)}`,
      date: adj.date,
      type: isDamage ? 'damage' : 'adjustment',
      ownership: adj.ownership,
      warehouse: adj.warehouseName,
      warehouseId: adj.warehouseId,
      locationId: line.locationId,
      batchNo: line.batchNo || '',
      item: line.itemName,
      productId: line.productId,
      unit: line.unit,
      baseUnit: line.baseUnit,
      conversionFactor: factor,
      qtyIn: isInbound ? line.qty : 0,
      qtyOut: isInbound ? 0 : line.qty,
      baseQtyIn: isInbound ? line.baseQty : 0,
      baseQtyOut: isInbound ? 0 : line.baseQty,
      unitCost: roundDecimal(
        adj.ownership === 'agency_owned' && line.qty > 0 ? totalLineCost / line.qty : 0,
        4
      ),
      cogsAmount: !isInbound && adj.ownership === 'agency_owned' ? totalLineCost : 0,
      qualityStatus: isDamage ? 'damaged' : 'available',
      costLayerId: layerId,
      sourceType: 'adjustment',
      sourceId: adj.id,
      sourceRef: adj.adjustmentNo,
      notes: line.reason || `تسوية مخزنية #${adj.adjustmentNo} (${adj.adjustmentKind})`,
      status: 'posted',
      orgId: tenantOrgId,
      branchId: branchId || undefined,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdBy: actor.uid,
    };
    uow.set(
      'inventory_movements',
      movId,
      stripUndefined({ ...mov, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
    );
  }

  let journalEntryId: string | undefined;
  if (adj.ownership === 'agency_owned') {
    const varianceTargetAcc =
      adj.adjustmentKind === 'opening_balance' ? openingEquityAcc : accounts.varianceAcc;
    const je = computeStockVariancePostingEntry({
      sourceType: 'inventory_adjustment',
      sourceId: adj.id,
      docNo: adj.adjustmentNo,
      date: adj.date,
      orgId: tenantOrgId,
      branchId: branchId || undefined,
      currencyCode,
      netSurplusValue,
      netShortageValue,
      description: `قيد تسوية مخزنية (${adj.adjustmentKind}) #${adj.adjustmentNo} - ${adj.warehouseName}`,
      accounts: { inventoryAcc: accounts.inventoryAcc, varianceAcc: varianceTargetAcc },
      createdBy: actor.uid,
    });
    if (je) {
      const bal = calculateJournalBalance(je.lines, je.exchangeRate);
      if (!bal.isBalanced) {
        throw new Error(`قيد التسوية المخزنية غير متوازن (الفرق: ${bal.diff}).`);
      }
      journalEntryId = je.id;
      uow.set(
        'journal_entries',
        je.id,
        stripUndefined({ ...je, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
      );
    }
  }

  uow.update('inventory_adjustments', adj.id, {
    status: 'posted',
    isPosted: true,
    journalEntryId,
    updatedAt: repo.serverNow(),
  });

  try {
    await uow.commit();
    await recordAuditLog({
      action: 'POST_INVENTORY_ADJUSTMENT',
      entityType: 'inventory_adjustments',
      entityId: adj.id,
      summary: `ترحيل تسوية مخزنية #${adj.adjustmentNo} (${adj.adjustmentKind})`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `inventory_adjustments/${adj.id}`);
  }
}

export async function saveOwnershipConversion(conv: OwnershipConversion, isNew: boolean) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    const existing =
      (await repo.getById<Record<string, unknown>>('ownership_conversions', conv.id)) || {};
    if (existing.orgId && existing.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: مستند تحويل الملكية لا ينتمي للشركة النشطة.');
    }
    if (existing.status === 'posted' || existing.status === 'reversed') {
      throw new Error('لا يمكن تعديل مستند تحويل ملكية مرحّل.');
    }
    const [wh, farmer, prod, conversions, units, settings] = await Promise.all([
      assertForeignKey('warehouses', conv.warehouseId, tenantOrgId, 'المستودع'),
      assertForeignKey('farmers', conv.farmerId, tenantOrgId, 'المزارع'),
      assertForeignKey('produce_items', conv.productId, tenantOrgId, 'الصنف'),
      repo.listByOrg<ProductUnitConversion>('product_unit_conversions', tenantOrgId),
      repo.listByOrg<MeasureUnit>('measure_units', tenantOrgId),
      getCompanySettingsForOrg(tenantOrgId),
    ]);
    await assertUniqueField(
      'ownership_conversions',
      tenantOrgId,
      'conversionNo',
      conv.conversionNo,
      conv.id,
      'رقم مستند تحويل الملكية'
    );
    if (conv.consignmentId) {
      await assertForeignKey('consignments', conv.consignmentId, tenantOrgId, 'سند الأمانة');
    }
    if (conv.paymentMode === 'cash') {
      await assertCashboxOrCollectorForeignKey(
        conv.cashboxId,
        tenantOrgId,
        settings.showCollectorsInCashboxes,
        'الصندوق'
      );
    }

    const product = prod as unknown as ProduceItem;
    const qty = assertPositiveDecimal(conv.qty, 'كمية البضاعة المشتراة من الأمانة', 4);
    const { factor, baseUnit } = resolveConversionFactor({
      productId: product.id,
      itemName: product.name,
      unitName: conv.unit,
      defaultUnit: product.defaultUnit,
      conversions,
      measureUnits: units,
    });
    const usedFactor = conv.conversionFactor > 0 ? conv.conversionFactor : factor;
    const baseQty = toBaseQuantity(qty, usedFactor);
    const agreedUnitPrice = assertPositiveDecimal(conv.agreedUnitPrice, 'سعر التملك المتفق عليه', 2);
    const totalAmount = roundMoney(qty * agreedUnitPrice);

    await repo.upsert(
      'ownership_conversions',
      conv.id,
      stripUndefined({
        ...conv,
        warehouseName: String(wh.name || conv.warehouseName),
        farmerName: String(farmer.name || conv.farmerName),
        itemName: product.name,
        baseUnit,
        conversionFactor: usedFactor,
        qty,
        baseQty,
        agreedUnitPrice,
        totalAmount,
        exchangeRate: assertPositiveDecimal(conv.exchangeRate || 1, 'سعر الصرف', 4),
        isPosted: false,
        status: conv.status === 'approved' ? 'approved' : 'draft',
        orgId: tenantOrgId,
        branchId:
          (existing.branchId as string | undefined) || conv.branchId || branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: (existing.createdBy as string | undefined) || actor.uid,
        createdAt: existing.createdAt || repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: isNew ? 'CREATE_OWNERSHIP_CONVERSION' : 'UPDATE_OWNERSHIP_CONVERSION',
      entityType: 'ownership_conversions',
      entityId: conv.id,
      summary: `${isNew ? 'إنشاء' : 'تحديث'} تحويل ملكية أمانة إلى مخزون الوكالة #${conv.conversionNo} (${String(farmer.name)})`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `ownership_conversions/${conv.id}`);
  }
}

export async function postOwnershipConversion(convOrId: OwnershipConversion | string) {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  const id = typeof convOrId === 'string' ? convOrId : convOrId.id;
  const fresh = await repo.getById<OwnershipConversion>('ownership_conversions', id);
  const conv = fresh || (typeof convOrId === 'string' ? null : convOrId);
  if (!conv) throw new Error('مستند تحويل الملكية غير موجود.');
  if (conv.isPosted || conv.status === 'posted') {
    throw new Error('مستند تحويل الملكية مرحّل مسبقاً.');
  }

  const tenantOrgId = conv.orgId || getActiveOrgId();
  const branchId = conv.branchId || getActiveBranchId();
  const [settings, accounts, farmerApAcc, cashResolved] = await Promise.all([
    getCompanySettingsForOrg(tenantOrgId),
    getCompanySettingsForOrg(tenantOrgId).then((s) => resolveCommercialAccountMap(tenantOrgId, s)),
    resolveTenantAccount(tenantOrgId, '2101', 'acc_2101', 'ذمم الموردين وأمانات المزارعين'),
    conv.paymentMode === 'cash'
      ? resolveCashboxAccountingAccount(conv.cashboxId, tenantOrgId, await getCompanySettingsForOrg(tenantOrgId))
      : Promise.resolve(null),
  ]);

  if (conv.paymentMode === 'cash') {
    await assertCashboxOrCollectorForeignKey(
      conv.cashboxId,
      tenantOrgId,
      settings.showCollectorsInCashboxes,
      'الصندوق'
    );
  }

  let consDoc: ConsignmentReceipt | null = null;
  if (conv.consignmentId) {
    consDoc = (await assertForeignKey(
      'consignments',
      conv.consignmentId,
      tenantOrgId,
      'سند استلام الأمانة'
    )) as unknown as ConsignmentReceipt;
    if (!consDoc.isPosted || consDoc.status !== 'posted') {
      throw new Error('يجب أن يكون سند استلام الأمانة مرحّلاً قبل تحويل ملكيته.');
    }
    const remaining = Number(consDoc.remainingCount ?? consDoc.packageCount) || 0;
    if (remaining + 0.0001 < conv.qty) {
      throw new Error(
        `المتبقي في سند الأمانة #${consDoc.receiptNo} (${remaining}) لا يكفي لتحويل (${conv.qty}).`
      );
    }
  }

  const uow = repo.createUnitOfWork();
  const baseUnitCost =
    conv.baseQty > 0 ? roundDecimal(conv.totalAmount / conv.baseQty, 4) : conv.agreedUnitPrice;

  // 1. Issue from Consignment Custody (zero agency asset cost)
  const movOutId = generateId('mov');
  const movOut: InventoryMovement = {
    id: movOutId,
    movementNo: `CONV-OUT-${conv.conversionNo}`,
    date: conv.date,
    type: 'conversion',
    ownership: 'consignment',
    warehouse: consDoc?.warehouse || conv.warehouseName,
    warehouseId: consDoc ? undefined : conv.warehouseId,
    batchNo: conv.batchNo || consDoc?.batchNo || '',
    item: conv.itemName,
    productId: conv.productId,
    unit: conv.unit,
    baseUnit: conv.baseUnit,
    conversionFactor: conv.conversionFactor,
    qtyIn: 0,
    qtyOut: conv.qty,
    baseQtyIn: 0,
    baseQtyOut: conv.baseQty,
    unitCost: 0,
    farmerId: conv.farmerId,
    farmerName: conv.farmerName,
    sourceType: 'ownership_conversion',
    sourceId: conv.id,
    sourceRef: conv.conversionNo,
    notes: `تخريج أمانة للتحويل إلى مخزون الوكالة #${conv.conversionNo}`,
    status: 'posted',
    orgId: tenantOrgId,
    branchId: branchId || undefined,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdBy: actor.uid,
  };
  uow.set(
    'inventory_movements',
    movOutId,
    stripUndefined({ ...movOut, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
  );

  // 2. Receive into Agency Owned Stock + Cost Layer
  const layerId = generateId('layer');
  const layer: InventoryCostLayer = {
    id: layerId,
    date: conv.date,
    warehouseId: conv.warehouseId,
    warehouseName: conv.warehouseName,
    productId: conv.productId,
    itemName: conv.itemName,
    ownership: 'agency_owned',
    batchNo: conv.batchNo || '',
    sourceType: 'ownership_conversion',
    sourceId: conv.id,
    sourceRef: conv.conversionNo,
    originalBaseQty: conv.baseQty,
    remainingBaseQty: conv.baseQty,
    unitCost: baseUnitCost,
    allocatedExtraCostPerUnit: 0,
    totalValueRemaining: roundMoney(conv.totalAmount),
    currencyCode: conv.currencyCode,
    status: 'active',
    orgId: tenantOrgId,
    branchId: branchId || undefined,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdBy: actor.uid,
  };
  uow.set(
    'inventory_cost_layers',
    layerId,
    stripUndefined({ ...layer, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
  );

  const movInId = generateId('mov');
  const movIn: InventoryMovement = {
    id: movInId,
    movementNo: `CONV-IN-${conv.conversionNo}`,
    date: conv.date,
    type: 'conversion',
    ownership: 'agency_owned',
    warehouse: conv.warehouseName,
    warehouseId: conv.warehouseId,
    batchNo: conv.batchNo || '',
    item: conv.itemName,
    productId: conv.productId,
    unit: conv.unit,
    baseUnit: conv.baseUnit,
    conversionFactor: conv.conversionFactor,
    qtyIn: conv.qty,
    qtyOut: 0,
    baseQtyIn: conv.baseQty,
    baseQtyOut: 0,
    unitCost: roundDecimal(baseUnitCost * (conv.conversionFactor || 1), 4),
    qualityStatus: 'available',
    costLayerId: layerId,
    farmerId: conv.farmerId,
    farmerName: conv.farmerName,
    sourceType: 'ownership_conversion',
    sourceId: conv.id,
    sourceRef: conv.conversionNo,
    notes: `استلام كمخزون مملوك للوكالة من تحويل #${conv.conversionNo}`,
    status: 'posted',
    orgId: tenantOrgId,
    branchId: branchId || undefined,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdBy: actor.uid,
  };
  uow.set(
    'inventory_movements',
    movInId,
    stripUndefined({ ...movIn, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
  );

  if (consDoc) {
    const nextSold = roundMoney((Number(consDoc.soldCount) || 0) + conv.qty);
    const nextRemaining = Math.max(0, roundMoney((Number(consDoc.packageCount) || 0) - nextSold));
    uow.update('consignments', consDoc.id, {
      soldCount: nextSold,
      remainingCount: nextRemaining,
      updatedAt: repo.serverNow(),
    });
  }

  // 3. Journal Entry: Dr Commercial Inventory (1106) / Cr Farmer AP (2101) or Cashbox
  const settlementAcc =
    conv.paymentMode === 'cash' && cashResolved ? cashResolved.account : farmerApAcc;
  const je = computeOwnershipConversionPostingEntry({
    conversion: conv,
    inventoryAcc: accounts.inventoryAcc,
    settlementAcc,
    createdBy: actor.uid,
  });
  let journalEntryId: string | undefined;
  if (je) {
    const bal = calculateJournalBalance(je.lines, je.exchangeRate);
    if (!bal.isBalanced) {
      throw new Error(`قيد تحويل الملكية غير متوازن (الفرق: ${bal.diff}).`);
    }
    journalEntryId = je.id;
    uow.set(
      'journal_entries',
      je.id,
      stripUndefined({ ...je, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
    );
  }

  uow.update('ownership_conversions', conv.id, {
    status: 'posted',
    isPosted: true,
    journalEntryId,
    updatedAt: repo.serverNow(),
  });

  try {
    await uow.commit();
    await recordAuditLog({
      action: 'POST_OWNERSHIP_CONVERSION',
      entityType: 'ownership_conversions',
      entityId: conv.id,
      summary: `ترحيل تحويل ملكية أمانة إلى مخزون الوكالة #${conv.conversionNo} بقيمة ${conv.totalAmount}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `ownership_conversions/${conv.id}`);
  }
}

export { generateUniqueDocCode };
