import { OperationType } from '../../lib/firebase';
import { getActiveRepository } from '../../repositories';
import {
  CommercialSalesInvoice,
  CommercialSalesLine,
  ConsignmentInvoice,
  CreditCustomer,
  InventoryCostLayer,
  InventoryMovement,
  JournalEntry,
  MeasureUnit,
  ProduceItem,
  ProductUnitConversion,
  SalesDelivery,
  SalesOrder,
  SalesQuotation,
  SalesReturn,
  StockReservation,
  UserProfile,
  Voucher,
  Warehouse,
} from '../../types/accounting';
import {
  calculateCommercialSalesInvoiceTotals,
  calculateCommercialSalesLineTotals,
  computeCommercialSalesPostingEntry,
  computeSalesDeliveryPostingEntry,
  computeSalesReturnPostingEntry,
  computeWarehouseStockPositions,
  consumeCommercialStockCost,
  resolveConversionFactor,
  toBaseQuantity,
} from '../../utils/commercialInventory';
import {
  calculateInvoiceTotals,
  calculateJournalBalance,
  generateId,
  generateUniqueDocCode,
  roundDecimal,
  roundMoney,
} from '../../utils/format';
import {
  assertCashboxOrCollectorForeignKey,
  assertCreditBuyerForeignKey,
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
  rethrowServiceError,
  stripUndefined,
} from './tenant';
import {
  createStockReservation,
  generateNextSequenceNumber,
  resolveCommercialAccountMap,
} from './warehouseService';

async function normalizeCommercialSalesLines(
  orgId: string,
  rawLines: CommercialSalesLine[],
  defaultWarehouse?: Warehouse
): Promise<CommercialSalesLine[]> {
  const repo = getActiveRepository();
  const [items, conversions, units] = await Promise.all([
    repo.listByOrg<ProduceItem>('produce_items', orgId),
    repo.listByOrg<ProductUnitConversion>('product_unit_conversions', orgId),
    repo.listByOrg<MeasureUnit>('measure_units', orgId),
  ]);
  const itemMap = new Map(items.filter((i) => !i.deletedAt).map((i) => [i.id, i]));

  return rawLines.map((line) => {
    const prod = itemMap.get(line.productId);
    const { factor, baseUnit } = resolveConversionFactor({
      productId: line.productId,
      itemName: line.itemName,
      unitName: line.unit || prod?.defaultUnit || '',
      defaultUnit: prod?.defaultUnit || line.baseUnit || line.unit,
      conversions,
      measureUnits: units,
    });
    const usedFactor = Number(line.conversionFactor) > 0 ? Number(line.conversionFactor) : factor;
    return calculateCommercialSalesLineTotals({
      ...line,
      itemName: prod?.name || line.itemName,
      unit: line.unit || prod?.defaultUnit || baseUnit,
      baseUnit,
      conversionFactor: usedFactor,
      qty: assertPositiveDecimal(line.qty, `كمية البيع (${prod?.name || line.itemName})`, 4),
      unitPrice: assertNonNegativeDecimal(line.unitPrice, `سعر البيع (${prod?.name || line.itemName})`, 2),
      warehouseId: line.warehouseId || defaultWarehouse?.id,
      warehouseName: line.warehouseName || defaultWarehouse?.name,
    });
  });
}

async function computeCustomerCurrentArBalance(orgId: string, customerId: string): Promise<number> {
  const repo = getActiveRepository();
  const [custDoc, agencyInvs, commInvs, salesRets, vouchers] = await Promise.all([
    repo.getById<CreditCustomer>('customers', customerId),
    repo.listByOrg<ConsignmentInvoice>('invoices', orgId),
    repo.listByOrg<CommercialSalesInvoice>('commercial_sales_invoices', orgId),
    repo.listByOrg<SalesReturn>('sales_returns', orgId),
    repo.listByOrg<Voucher>('vouchers', orgId),
  ]);

  let bal = Number(custDoc?.openingBalance || 0);
  for (const inv of agencyInvs) {
    if (inv.deletedAt || !inv.isPosted || inv.status !== 'posted') continue;
    const rate = Number(inv.exchangeRate) || 1;
    for (const cl of inv.creditLines || []) {
      if (cl.customerId === customerId) {
        const lineRate = Number(cl.exchangeRate) || rate;
        bal += ((Number(cl.qty) || 0) * (Number(cl.price) || 0) + (Number(cl.fees) || 0)) * lineRate;
      }
    }
  }
  for (const inv of commInvs) {
    if (inv.deletedAt || !inv.isPosted || inv.status !== 'posted') continue;
    if (inv.customerId === customerId && inv.remainingAmount > 0) {
      bal += Number(inv.remainingAmount) * (Number(inv.exchangeRate) || 1);
    }
  }
  for (const ret of salesRets) {
    if (ret.deletedAt || !ret.isPosted || ret.status !== 'posted') continue;
    if (ret.customerId === customerId && ret.refundMode === 'reduce_ar') {
      bal -= Number(ret.netTotal) * (Number(ret.exchangeRate) || 1);
    }
  }
  for (const v of vouchers) {
    if (v.deletedAt || !v.isPosted || v.status !== 'posted') continue;
    if (v.partyType === 'customer' && v.partyId === customerId) {
      const base = Number(v.amount) * (Number(v.exchangeRate) || 1);
      bal += v.type === 'receipt' ? -base : base;
    }
  }
  return roundMoney(bal);
}

async function consumeMatchingReservations(params: {
  orgId: string;
  warehouseId: string;
  productId: string;
  batchNo?: string;
  salesOrderId?: string;
  baseQtyToConsume: number;
  allReservations: StockReservation[];
  uow: ReturnType<ReturnType<typeof getActiveRepository>['createUnitOfWork']>;
}): Promise<number> {
  const { orgId, warehouseId, productId, batchNo, salesOrderId, baseQtyToConsume, allReservations, uow } =
    params;
  if (!salesOrderId) return 0;
  const repo = getActiveRepository();
  let remaining = baseQtyToConsume;
  let consumedFromOrder = 0;

  const orderRes = allReservations.filter(
    (r) =>
      !r.deletedAt &&
      r.orgId === orgId &&
      r.sourceId === salesOrderId &&
      (r.status === 'active' || r.status === 'partially_consumed') &&
      r.warehouseId === warehouseId &&
      r.productId === productId &&
      (!batchNo || !r.batchNo || r.batchNo === batchNo) &&
      r.remainingBaseQty > 0
  );

  for (const r of orderRes) {
    if (remaining <= 0) break;
    const take = roundDecimal(Math.min(remaining, r.remainingBaseQty), 4);
    const nextConsumed = roundDecimal((Number(r.consumedBaseQty) || 0) + take, 4);
    const nextRemaining = roundDecimal(Math.max(0, r.remainingBaseQty - take), 4);
    r.consumedBaseQty = nextConsumed;
    r.remainingBaseQty = nextRemaining;
    r.status = nextRemaining <= 0.0001 ? 'consumed' : 'partially_consumed';
    uow.update('stock_reservations', r.id, {
      consumedBaseQty: nextConsumed,
      remainingBaseQty: nextRemaining,
      status: r.status,
      updatedAt: repo.serverNow(),
    });
    remaining = roundDecimal(remaining - take, 4);
    consumedFromOrder = roundDecimal(consumedFromOrder + take, 4);
  }
  return consumedFromOrder;
}

export async function saveSalesQuotation(quotation: SalesQuotation, isNew: boolean) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    const existing =
      (await repo.getById<Record<string, unknown>>('sales_quotations', quotation.id)) || {};
    if (existing.orgId && existing.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: عرض السعر لا ينتمي للشركة النشطة.');
    }
    const [customer, wh] = await Promise.all([
      assertCreditBuyerForeignKey(quotation.customerId, tenantOrgId, 'العميل'),
      assertForeignKey('warehouses', quotation.warehouseId, tenantOrgId, 'المستودع') as Promise<
        Record<string, unknown>
      >,
    ]);
    await assertUniqueField(
      'sales_quotations',
      tenantOrgId,
      'quotationNo',
      quotation.quotationNo,
      quotation.id,
      'رقم عرض السعر'
    );
    const warehouse = wh as unknown as Warehouse;
    const cleanLines = await normalizeCommercialSalesLines(
      tenantOrgId,
      quotation.lines || [],
      warehouse
    );
    const computed = calculateCommercialSalesInvoiceTotals({ lines: cleanLines });

    await repo.upsert(
      'sales_quotations',
      quotation.id,
      stripUndefined({
        ...quotation,
        customerName: String(customer.name || quotation.customerName),
        warehouseName: warehouse.name || quotation.warehouseName,
        exchangeRate: assertPositiveDecimal(quotation.exchangeRate || 1, 'سعر الصرف', 4),
        lines: computed.lines,
        subtotal: computed.subtotal,
        discountTotal: computed.lineDiscountTotal,
        taxTotal: computed.taxTotal,
        netTotal: computed.netTotal,
        status: quotation.status || 'draft',
        orgId: tenantOrgId,
        branchId:
          (existing.branchId as string | undefined) || quotation.branchId || branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: (existing.createdBy as string | undefined) || actor.uid,
        createdAt: existing.createdAt || repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: isNew ? 'CREATE_SALES_QUOTATION' : 'UPDATE_SALES_QUOTATION',
      entityType: 'sales_quotations',
      entityId: quotation.id,
      summary: `${isNew ? 'إنشاء' : 'تحديث'} عرض سعر ${quotation.quotationNo} للعميل ${String(customer.name)}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `sales_quotations/${quotation.id}`);
  }
}

export async function convertQuotationToOrder(quotationId: string): Promise<SalesOrder> {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const q = await repo.getById<SalesQuotation>('sales_quotations', quotationId);
  if (!q || q.orgId !== tenantOrgId || q.deletedAt) {
    throw new Error('عرض السعر غير موجود.');
  }
  const orderNo = await generateNextSequenceNumber('sales_order', 'SO', tenantOrgId);
  const orderId = generateId('so');
  const order: SalesOrder = {
    id: orderId,
    orderNo,
    date: new Date().toISOString().slice(0, 10),
    customerId: q.customerId,
    customerName: q.customerName,
    warehouseId: q.warehouseId,
    warehouseName: q.warehouseName,
    quotationId: q.id,
    quotationNo: q.quotationNo,
    currencyCode: q.currencyCode,
    exchangeRate: q.exchangeRate,
    subtotal: q.subtotal,
    discountTotal: q.discountTotal,
    taxTotal: q.taxTotal,
    netTotal: q.netTotal,
    autoReserveStock: true,
    status: 'draft',
    notes: q.notes ? `${q.notes} (محول من عرض سعر ${q.quotationNo})` : `محول من عرض سعر ${q.quotationNo}`,
    lines: q.lines,
    orgId: tenantOrgId,
    branchId: q.branchId || branchId || undefined,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdBy: actor.uid,
  };
  await saveSalesOrder(order, true);
  await repo.updateFields('sales_quotations', q.id, {
    status: 'closed',
    updatedAt: repo.serverNow(),
  });
  return order;
}

export async function saveSalesOrder(order: SalesOrder, isNew: boolean) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    const existing =
      (await repo.getById<Record<string, unknown>>('sales_orders', order.id)) || {};
    if (existing.orgId && existing.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: أمر البيع لا ينتمي للشركة النشطة.');
    }
    if (existing.status === 'delivered' || existing.status === 'closed') {
      throw new Error('لا يمكن تعديل أمر بيع مسلّم بالكامل أو مغلق.');
    }
    const [customer, wh] = await Promise.all([
      assertCreditBuyerForeignKey(order.customerId, tenantOrgId, 'العميل'),
      assertForeignKey('warehouses', order.warehouseId, tenantOrgId, 'المستودع') as Promise<
        Record<string, unknown>
      >,
    ]);
    await assertUniqueField(
      'sales_orders',
      tenantOrgId,
      'orderNo',
      order.orderNo,
      order.id,
      'رقم أمر البيع'
    );
    const warehouse = wh as unknown as Warehouse;
    const cleanLines = await normalizeCommercialSalesLines(
      tenantOrgId,
      order.lines || [],
      warehouse
    );
    const computed = calculateCommercialSalesInvoiceTotals({ lines: cleanLines });

    await repo.upsert(
      'sales_orders',
      order.id,
      stripUndefined({
        ...order,
        customerName: String(customer.name || order.customerName),
        warehouseName: warehouse.name || order.warehouseName,
        exchangeRate: assertPositiveDecimal(order.exchangeRate || 1, 'سعر الصرف', 4),
        lines: computed.lines,
        subtotal: computed.subtotal,
        discountTotal: computed.lineDiscountTotal,
        taxTotal: computed.taxTotal,
        netTotal: computed.netTotal,
        status: order.status || 'draft',
        orgId: tenantOrgId,
        branchId:
          (existing.branchId as string | undefined) || order.branchId || branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: (existing.createdBy as string | undefined) || actor.uid,
        createdAt: existing.createdAt || repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: isNew ? 'CREATE_SALES_ORDER' : 'UPDATE_SALES_ORDER',
      entityType: 'sales_orders',
      entityId: order.id,
      summary: `${isNew ? 'إنشاء' : 'تحديث'} أمر بيع ${order.orderNo} للعميل ${String(customer.name)}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `sales_orders/${order.id}`);
  }
}

export async function approveSalesOrder(orderId: string) {
  const repo = getActiveRepository();
  const tenantOrgId = getActiveOrgId();
  const order = await repo.getById<SalesOrder>('sales_orders', orderId);
  if (!order || order.orgId !== tenantOrgId || order.deletedAt) {
    throw new Error('أمر البيع غير موجود.');
  }
  if (order.status !== 'draft') {
    throw new Error('يمكن اعتماد أمر البيع من حالة المسودة فقط.');
  }
  const settings = await getCompanySettingsForOrg(tenantOrgId);

  if (settings.autoReserveOnSalesOrder !== false && order.autoReserveStock !== false) {
    for (const line of order.lines || []) {
      await createStockReservation({
        warehouseId: line.warehouseId || order.warehouseId,
        productId: line.productId,
        itemName: line.itemName,
        unit: line.unit,
        qty: line.qty,
        batchNo: line.batchNo,
        locationId: line.locationId,
        sourceType: 'sales_order',
        sourceId: order.id,
        sourceRef: order.orderNo,
        notes: `حجز آلي لأمر البيع #${order.orderNo}`,
      });
    }
  }

  try {
    await repo.updateFields('sales_orders', orderId, {
      status: 'approved',
      updatedAt: repo.serverNow(),
    });
    await recordAuditLog({
      action: 'APPROVE_SALES_ORDER',
      entityType: 'sales_orders',
      entityId: orderId,
      summary: `اعتماد أمر البيع ${order.orderNo} بقيمة ${order.netTotal}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.UPDATE, `sales_orders/${orderId}`);
  }
}

export async function saveSalesDelivery(delivery: SalesDelivery, isNew: boolean) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    const existing =
      (await repo.getById<Record<string, unknown>>('sales_deliveries', delivery.id)) || {};
    if (existing.orgId && existing.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: إذن التسليم لا ينتمي للشركة النشطة.');
    }
    if (existing.status === 'posted' || existing.status === 'reversed') {
      throw new Error('لا يمكن تعديل إذن تسليم مبيعات مرحّل.');
    }
    const [customer, wh] = await Promise.all([
      assertCreditBuyerForeignKey(delivery.customerId, tenantOrgId, 'العميل'),
      assertForeignKey('warehouses', delivery.warehouseId, tenantOrgId, 'المستودع') as Promise<
        Record<string, unknown>
      >,
    ]);
    await assertUniqueField(
      'sales_deliveries',
      tenantOrgId,
      'deliveryNo',
      delivery.deliveryNo,
      delivery.id,
      'رقم إذن التسليم'
    );
    const warehouse = wh as unknown as Warehouse;
    const cleanLines = await normalizeCommercialSalesLines(
      tenantOrgId,
      delivery.lines || [],
      warehouse
    );
    const totalCogs = roundMoney(cleanLines.reduce((s, l) => s + l.cogsAmount, 0));

    await repo.upsert(
      'sales_deliveries',
      delivery.id,
      stripUndefined({
        ...delivery,
        customerName: String(customer.name || delivery.customerName),
        warehouseName: warehouse.name || delivery.warehouseName,
        exchangeRate: assertPositiveDecimal(delivery.exchangeRate || 1, 'سعر الصرف', 4),
        lines: cleanLines,
        totalCogs,
        isPosted: false,
        status: 'draft',
        orgId: tenantOrgId,
        branchId:
          (existing.branchId as string | undefined) || delivery.branchId || branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: (existing.createdBy as string | undefined) || actor.uid,
        createdAt: existing.createdAt || repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: isNew ? 'CREATE_SALES_DELIVERY' : 'UPDATE_SALES_DELIVERY',
      entityType: 'sales_deliveries',
      entityId: delivery.id,
      summary: `${isNew ? 'إنشاء' : 'تحديث'} إذن تسليم مبيعات ${delivery.deliveryNo} للعميل ${String(customer.name)}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `sales_deliveries/${delivery.id}`);
  }
}

export async function postSalesDelivery(deliveryOrId: SalesDelivery | string) {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  const id = typeof deliveryOrId === 'string' ? deliveryOrId : deliveryOrId.id;
  const fresh = await repo.getById<SalesDelivery>('sales_deliveries', id);
  const delivery = fresh || (typeof deliveryOrId === 'string' ? null : deliveryOrId);
  if (!delivery) throw new Error('إذن التسليم غير موجود.');
  if (delivery.isPosted || delivery.status === 'posted') {
    throw new Error('إذن التسليم مرحّل مسبقاً.');
  }
  if (!delivery.lines || delivery.lines.length === 0) {
    throw new Error('لا يحتوي إذن التسليم على أي أصناف.');
  }

  const tenantOrgId = delivery.orgId || getActiveOrgId();
  const branchId = delivery.branchId || getActiveBranchId();
  const [settings, warehouses, items, movements, reservations, costLayers] = await Promise.all([
    getCompanySettingsForOrg(tenantOrgId),
    repo.listByOrg<Warehouse>('warehouses', tenantOrgId),
    repo.listByOrg<ProduceItem>('produce_items', tenantOrgId),
    repo.listByOrg<InventoryMovement>('inventory_movements', tenantOrgId),
    repo.listByOrg<StockReservation>('stock_reservations', tenantOrgId),
    repo.listByOrg<InventoryCostLayer>('inventory_cost_layers', tenantOrgId),
  ]);
  const positions = computeWarehouseStockPositions({
    movements,
    reservations,
    warehouses,
    produceItems: items,
    costLayers,
  });
  const itemMap = new Map(items.filter((i) => !i.deletedAt).map((i) => [i.id, i]));
  const workingLayers = costLayers.map((l) => ({ ...l }));
  const workingReservations = reservations.map((r) => ({ ...r }));
  const accounts = await resolveCommercialAccountMap(tenantOrgId, settings);
  const uow = repo.createUnitOfWork();

  const updatedLines: CommercialSalesLine[] = [];
  let totalCogs = 0;

  for (const line of delivery.lines) {
    const whId = line.warehouseId || delivery.warehouseId;
    const whName = line.warehouseName || delivery.warehouseName;
    const prod = itemMap.get(line.productId);

    // Strictly agency_owned stock positions (consignment NEVER deducted for commercial sales)
    const matching = positions.filter(
      (p) =>
        p.ownership === 'agency_owned' &&
        p.warehouseId === whId &&
        p.productId === line.productId &&
        (!line.batchNo || !p.batchNo || p.batchNo === line.batchNo)
    );
    const physicalBase = matching.reduce((s, p) => s + p.physicalAvailableQty, 0);
    const availableToSell = matching.reduce((s, p) => s + p.availableToSellQty, 0);
    const currentVal = matching.reduce((s, p) => s + p.totalStockValue, 0);

    const consumedFromOrder = await consumeMatchingReservations({
      orgId: tenantOrgId,
      warehouseId: whId,
      productId: line.productId,
      batchNo: line.batchNo,
      salesOrderId: delivery.salesOrderId,
      baseQtyToConsume: line.baseQty,
      allReservations: workingReservations,
      uow,
    });
    const effectiveAvailable = roundDecimal(availableToSell + consumedFromOrder, 4);

    if (!settings.allowNegativeCommercialStock && effectiveAvailable + 0.0001 < line.baseQty) {
      throw new Error(
        `الرصيد التجاري المتاح للبيع من "${line.itemName}" في "${whName}" (${effectiveAvailable} ${line.baseUnit}) غير كافٍ لتسليم (${line.baseQty} ${line.baseUnit}). مخزون الأمانات معزول تماماً.`
      );
    }

    const bucketLayers = workingLayers.filter(
      (l) =>
        !l.deletedAt &&
        l.status === 'active' &&
        l.remainingBaseQty > 0 &&
        l.warehouseId === whId &&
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
      fallbackUnitCost: Number(prod?.defaultPurchasePrice) || line.unitCost || 0,
    });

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

    totalCogs = roundMoney(totalCogs + consumption.totalCogs);
    updatedLines.push(
      calculateCommercialSalesLineTotals({
        ...line,
        unitCost: consumption.avgUnitCost,
        cogsAmount: consumption.totalCogs,
      })
    );

    const movId = generateId('mov');
    const mov: InventoryMovement = {
      id: movId,
      movementNo: `SD-${delivery.deliveryNo}-${line.id.slice(-4)}`,
      date: delivery.date,
      type: 'issue',
      ownership: 'agency_owned',
      warehouse: whName,
      warehouseId: whId,
      locationId: line.locationId,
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
      unitCost: roundDecimal(consumption.avgUnitCost * (line.conversionFactor || 1), 4),
      cogsAmount: consumption.totalCogs,
      qualityStatus: 'available',
      sourceType: 'sales_delivery',
      sourceId: delivery.id,
      sourceRef: delivery.deliveryNo,
      notes: `صرف تسليم مبيعات تجارية #${delivery.deliveryNo} - ${delivery.customerName}`,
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

  const nextDelivery: SalesDelivery = {
    ...delivery,
    lines: updatedLines,
    totalCogs,
  };
  let journalEntryId: string | undefined;
  const je = computeSalesDeliveryPostingEntry({
    delivery: nextDelivery,
    accounts,
    createdBy: actor.uid,
  });
  if (je) {
    const bal = calculateJournalBalance(je.lines, je.exchangeRate);
    if (!bal.isBalanced) {
      throw new Error(`قيد تكلفة تسليم المبيعات غير متوازن (الفرق: ${bal.diff}).`);
    }
    journalEntryId = je.id;
    uow.set(
      'journal_entries',
      je.id,
      stripUndefined({ ...je, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
    );
  }

  if (delivery.salesOrderId) {
    const order = await repo.getById<SalesOrder>('sales_orders', delivery.salesOrderId);
    if (order && !order.deletedAt) {
      const priorDeliveries = await repo.listByOrg<SalesDelivery>('sales_deliveries', tenantOrgId, [
        { field: 'salesOrderId', op: '==', value: order.id },
      ]);
      const deliveredByProd = new Map<string, number>();
      for (const d of priorDeliveries) {
        if (!d.deletedAt && d.isPosted && d.status === 'posted' && d.id !== delivery.id) {
          for (const dl of d.lines || []) {
            deliveredByProd.set(dl.productId, roundDecimal((deliveredByProd.get(dl.productId) || 0) + dl.baseQty, 4));
          }
        }
      }
      for (const dl of updatedLines) {
        deliveredByProd.set(dl.productId, roundDecimal((deliveredByProd.get(dl.productId) || 0) + dl.baseQty, 4));
      }
      const allDelivered = (order.lines || []).every(
        (ol) => (deliveredByProd.get(ol.productId) || 0) + 0.0001 >= ol.baseQty
      );
      uow.update('sales_orders', order.id, {
        status: allDelivered ? 'delivered' : 'partially_delivered',
        updatedAt: repo.serverNow(),
      });
    }
  }

  uow.update('sales_deliveries', delivery.id, {
    lines: updatedLines,
    totalCogs,
    status: 'posted',
    isPosted: true,
    journalEntryId,
    updatedAt: repo.serverNow(),
  });

  try {
    await uow.commit();
    await recordAuditLog({
      action: 'POST_SALES_DELIVERY',
      entityType: 'sales_deliveries',
      entityId: delivery.id,
      summary: `ترحيل إذن تسليم المبيعات ${delivery.deliveryNo} (COGS: ${totalCogs})`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `sales_deliveries/${delivery.id}`);
  }
}

async function assertActorDiscountCap(
  orgId: string,
  actorUid: string,
  subtotal: number,
  totalDiscount: number
) {
  if (subtotal <= 0 || totalDiscount <= 0) return;
  const userProfile = await getActiveRepository().getById<UserProfile>('users', actorUid);
  if (!userProfile || userProfile.orgId !== orgId) return;
  if (
    userProfile.maxDiscountPercent !== null &&
    userProfile.maxDiscountPercent !== undefined &&
    Number(userProfile.maxDiscountPercent) >= 0
  ) {
    const effectivePct = (totalDiscount / subtotal) * 100;
    if (effectivePct > Number(userProfile.maxDiscountPercent) + 0.01) {
      throw new Error(
        `نسبة الخصم الإجمالية (${roundDecimal(effectivePct, 2)}%) تتجاوز الحد الأقصى المسموح به للمستخدم (${userProfile.maxDiscountPercent}%).`
      );
    }
  }
}

export async function saveCommercialSalesInvoice(invoice: CommercialSalesInvoice, isNew: boolean) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    const existing =
      (await repo.getById<Record<string, unknown>>('commercial_sales_invoices', invoice.id)) || {};
    if (existing.orgId && existing.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: فاتورة البيع التجاري لا تنتمي للشركة النشطة.');
    }
    if (existing.status === 'posted' || existing.status === 'reversed') {
      throw new Error('لا يمكن تعديل فاتورة مبيعات تجارية مرحّلة أو معكوسة.');
    }
    const [customer, wh, settings] = await Promise.all([
      assertCreditBuyerForeignKey(invoice.customerId, tenantOrgId, 'العميل'),
      assertForeignKey('warehouses', invoice.warehouseId, tenantOrgId, 'المستودع') as Promise<
        Record<string, unknown>
      >,
      getCompanySettingsForOrg(tenantOrgId),
    ]);
    await assertUniqueField(
      'commercial_sales_invoices',
      tenantOrgId,
      'invoiceNo',
      invoice.invoiceNo,
      invoice.id,
      'رقم فاتورة المبيعات التجارية'
    );
    if (invoice.idempotencyKey) {
      await assertUniqueField(
        'commercial_sales_invoices',
        tenantOrgId,
        'idempotencyKey',
        invoice.idempotencyKey,
        invoice.id,
        'مفتاح منع التكرار'
      );
    }

    const warehouse = wh as unknown as Warehouse;
    const cleanLines = await normalizeCommercialSalesLines(
      tenantOrgId,
      invoice.lines || [],
      warehouse
    );
    const headerDiscount = assertNonNegativeDecimal(invoice.headerDiscount, 'خصم الفاتورة', 2);
    const additionalFees = assertNonNegativeDecimal(invoice.additionalFees, 'رسوم إضافية', 2);
    const paidInput =
      invoice.paymentType === 'آجل'
        ? 0
        : assertNonNegativeDecimal(invoice.paidAmount, 'المبلغ المحصل', 2);

    const computed = calculateCommercialSalesInvoiceTotals({
      lines: cleanLines,
      headerDiscount,
      additionalFees,
      paidAmount: paidInput,
    });
    await assertActorDiscountCap(
      tenantOrgId,
      actor.uid,
      computed.subtotal,
      roundMoney(computed.lineDiscountTotal + computed.headerDiscount)
    );

    const finalPaid =
      invoice.paymentType === 'نقد' ? computed.netTotal : Math.min(computed.netTotal, paidInput);
    const finalRemaining = roundMoney(Math.max(0, computed.netTotal - finalPaid));

    if (finalPaid > 0 && invoice.cashboxId) {
      await assertCashboxOrCollectorForeignKey(
        invoice.cashboxId,
        tenantOrgId,
        settings.showCollectorsInCashboxes,
        'الصندوق'
      );
    }

    await repo.upsert(
      'commercial_sales_invoices',
      invoice.id,
      stripUndefined({
        ...invoice,
        customerName: String(customer.name || invoice.customerName),
        warehouseName: warehouse.name || invoice.warehouseName,
        exchangeRate: assertPositiveDecimal(invoice.exchangeRate || 1, 'سعر الصرف', 4),
        lines: computed.lines,
        subtotal: computed.subtotal,
        lineDiscountTotal: computed.lineDiscountTotal,
        headerDiscount: computed.headerDiscount,
        taxTotal: computed.taxTotal,
        additionalFees: computed.additionalFees,
        netTotal: computed.netTotal,
        paidAmount: finalPaid,
        remainingAmount: finalRemaining,
        totalCogs: computed.totalCogs,
        grossProfit: computed.grossProfit,
        profitMarginPercent: computed.profitMarginPercent,
        isPosted: false,
        status: invoice.status === 'approved' ? 'approved' : 'draft',
        orgId: tenantOrgId,
        branchId:
          (existing.branchId as string | undefined) || invoice.branchId || branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: (existing.createdBy as string | undefined) || actor.uid,
        createdAt: existing.createdAt || repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: isNew ? 'CREATE_COMMERCIAL_SALES_INVOICE' : 'UPDATE_COMMERCIAL_SALES_INVOICE',
      entityType: 'commercial_sales_invoices',
      entityId: invoice.id,
      summary: `${isNew ? 'إنشاء' : 'تحديث'} فاتورة مبيعات تجارية ${invoice.invoiceNo} - ${String(customer.name)}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `commercial_sales_invoices/${invoice.id}`);
  }
}

export async function postCommercialSalesInvoice(invoiceOrId: CommercialSalesInvoice | string) {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  const id = typeof invoiceOrId === 'string' ? invoiceOrId : invoiceOrId.id;
  const fresh = await repo.getById<CommercialSalesInvoice>('commercial_sales_invoices', id);
  const invoice = fresh || (typeof invoiceOrId === 'string' ? null : invoiceOrId);
  if (!invoice) throw new Error('فاتورة المبيعات التجارية غير موجودة.');
  if (invoice.isPosted || invoice.status === 'posted') {
    throw new Error('فاتورة المبيعات التجارية مرحّلة مسبقاً.');
  }
  if (invoice.status === 'reversed' || invoice.status === 'cancelled') {
    throw new Error('لا يمكن ترحيل فاتورة مبيعات معكوسة أو ملغاة.');
  }
  if (!invoice.lines || invoice.lines.length === 0) {
    throw new Error('لا تحتوي فاتورة المبيعات على أي أصناف.');
  }

  const tenantOrgId = invoice.orgId || getActiveOrgId();
  const branchId = invoice.branchId || getActiveBranchId();
  const [customerDoc, , settings] = await Promise.all([
    assertCreditBuyerForeignKey(invoice.customerId, tenantOrgId, 'العميل'),
    assertForeignKey('warehouses', invoice.warehouseId, tenantOrgId, 'المستودع'),
    getCompanySettingsForOrg(tenantOrgId),
  ]);

  let linkedDelivery: SalesDelivery | null = null;
  if (invoice.salesDeliveryId) {
    linkedDelivery = (await assertForeignKey(
      'sales_deliveries',
      invoice.salesDeliveryId,
      tenantOrgId,
      'إذن تسليم المبيعات'
    )) as unknown as SalesDelivery;
    if (!linkedDelivery.isPosted || linkedDelivery.status !== 'posted') {
      throw new Error('يجب ترحيل إذن تسليم المبيعات المرتبط أولاً قبل ترحيل الفاتورة.');
    }
  }

  const paidCash =
    invoice.paymentType === 'نقد'
      ? invoice.netTotal
      : invoice.paymentType === 'مختلط'
        ? Math.min(invoice.netTotal, invoice.paidAmount)
        : 0;
  if (paidCash > 0) {
    await assertCashboxOrCollectorForeignKey(
      invoice.cashboxId,
      tenantOrgId,
      settings.showCollectorsInCashboxes,
      'الصندوق'
    );
  }
  const creditAr = roundMoney(Math.max(0, invoice.netTotal - paidCash));
  const customerCreditLimit = Number(customerDoc.creditLimit || 0);
  if (creditAr > 0 && customerCreditLimit > 0) {
    const curAr = await computeCustomerCurrentArBalance(tenantOrgId, invoice.customerId);
    const creditInBase = roundMoney(creditAr * (Number(invoice.exchangeRate) || 1));
    if (curAr + creditInBase > customerCreditLimit + 0.01) {
      throw new Error(
        `تجاوز الحد الائتماني للعميل "${String(customerDoc.name)}": الرصيد الحالي (${curAr}) + الآجل الجديد (${creditInBase}) يتجاوز سقف الائتمان المسموح (${customerCreditLimit}).`
      );
    }
  }

  const accounts = await resolveCommercialAccountMap(tenantOrgId, settings, invoice.cashboxId);
  const uow = repo.createUnitOfWork();
  let updatedLines: CommercialSalesLine[] = [];

  if (linkedDelivery) {
    // Stock and COGS already deducted at SalesDelivery; copy authoritative COGS per line for margin reporting
    updatedLines = invoice.lines.map((line) => {
      const delLine = (linkedDelivery?.lines || []).find((dl) => dl.productId === line.productId);
      const unitCost = delLine ? delLine.unitCost : line.unitCost;
      const cogsAmount =
        delLine && delLine.baseQty > 0
          ? roundMoney((delLine.cogsAmount / delLine.baseQty) * line.baseQty)
          : line.cogsAmount;
      return calculateCommercialSalesLineTotals({ ...line, unitCost, cogsAmount });
    });
  } else {
    const [warehouses, items, movements, reservations, costLayers] = await Promise.all([
      repo.listByOrg<Warehouse>('warehouses', tenantOrgId),
      repo.listByOrg<ProduceItem>('produce_items', tenantOrgId),
      repo.listByOrg<InventoryMovement>('inventory_movements', tenantOrgId),
      repo.listByOrg<StockReservation>('stock_reservations', tenantOrgId),
      repo.listByOrg<InventoryCostLayer>('inventory_cost_layers', tenantOrgId),
    ]);
    const positions = computeWarehouseStockPositions({
      movements,
      reservations,
      warehouses,
      produceItems: items,
      costLayers,
    });
    const itemMap = new Map(items.filter((i) => !i.deletedAt).map((i) => [i.id, i]));
    const workingLayers = costLayers.map((l) => ({ ...l }));
    const workingReservations = reservations.map((r) => ({ ...r }));

    for (const line of invoice.lines) {
      const whId = line.warehouseId || invoice.warehouseId;
      const whName = line.warehouseName || invoice.warehouseName;
      const prod = itemMap.get(line.productId);

      const matching = positions.filter(
        (p) =>
          p.ownership === 'agency_owned' &&
          p.warehouseId === whId &&
          p.productId === line.productId &&
          (!line.batchNo || !p.batchNo || p.batchNo === line.batchNo)
      );
      const physicalBase = matching.reduce((s, p) => s + p.physicalAvailableQty, 0);
      const availableToSell = matching.reduce((s, p) => s + p.availableToSellQty, 0);
      const currentVal = matching.reduce((s, p) => s + p.totalStockValue, 0);

      const consumedFromOrder = await consumeMatchingReservations({
        orgId: tenantOrgId,
        warehouseId: whId,
        productId: line.productId,
        batchNo: line.batchNo,
        salesOrderId: invoice.salesOrderId,
        baseQtyToConsume: line.baseQty,
        allReservations: workingReservations,
        uow,
      });
      const effectiveAvailable = roundDecimal(availableToSell + consumedFromOrder, 4);

      if (!settings.allowNegativeCommercialStock && effectiveAvailable + 0.0001 < line.baseQty) {
        throw new Error(
          `الرصيد التجاري المتاح للبيع من "${line.itemName}" في "${whName}" (${effectiveAvailable} ${line.baseUnit}) غير كافٍ لإصدار الفاتورة (${line.baseQty} ${line.baseUnit}).`
        );
      }

      const bucketLayers = workingLayers.filter(
        (l) =>
          !l.deletedAt &&
          l.status === 'active' &&
          l.remainingBaseQty > 0 &&
          l.warehouseId === whId &&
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
        fallbackUnitCost: Number(prod?.defaultPurchasePrice) || line.unitCost || 0,
      });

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

      updatedLines.push(
        calculateCommercialSalesLineTotals({
          ...line,
          unitCost: consumption.avgUnitCost,
          cogsAmount: consumption.totalCogs,
        })
      );

      const movId = generateId('mov');
      const mov: InventoryMovement = {
        id: movId,
        movementNo: `CS-${invoice.invoiceNo}-${line.id.slice(-4)}`,
        date: invoice.date,
        type: 'issue',
        ownership: 'agency_owned',
        warehouse: whName,
        warehouseId: whId,
        locationId: line.locationId,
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
        unitCost: roundDecimal(consumption.avgUnitCost * (line.conversionFactor || 1), 4),
        cogsAmount: consumption.totalCogs,
        qualityStatus: 'available',
        sourceType: 'sales_invoice',
        sourceId: invoice.id,
        sourceRef: invoice.invoiceNo,
        notes: `صرف مبيعات تجارية مباشرة #${invoice.invoiceNo} - ${invoice.customerName}`,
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
  }

  const computed = calculateCommercialSalesInvoiceTotals({
    lines: updatedLines,
    headerDiscount: invoice.headerDiscount,
    additionalFees: invoice.additionalFees,
    paidAmount: paidCash,
  });
  await assertActorDiscountCap(
    tenantOrgId,
    actor.uid,
    computed.subtotal,
    roundMoney(computed.lineDiscountTotal + computed.headerDiscount)
  );

  const finalInvoice: CommercialSalesInvoice = {
    ...invoice,
    lines: computed.lines,
    subtotal: computed.subtotal,
    lineDiscountTotal: computed.lineDiscountTotal,
    headerDiscount: computed.headerDiscount,
    taxTotal: computed.taxTotal,
    additionalFees: computed.additionalFees,
    netTotal: computed.netTotal,
    paidAmount: computed.paidAmount,
    remainingAmount: computed.remainingAmount,
    totalCogs: computed.totalCogs,
    grossProfit: computed.grossProfit,
    profitMarginPercent: computed.profitMarginPercent,
  };

  let journalEntryId: string | undefined;
  const je = computeCommercialSalesPostingEntry({
    invoice: finalInvoice,
    accounts,
    includeCogsLines: !linkedDelivery,
    createdBy: actor.uid,
  });
  if (je) {
    const bal = calculateJournalBalance(je.lines, je.exchangeRate);
    if (!bal.isBalanced) {
      throw new Error(`قيد فاتورة المبيعات التجارية غير متوازن (الفرق: ${bal.diff}).`);
    }
    journalEntryId = je.id;
    uow.set(
      'journal_entries',
      je.id,
      stripUndefined({ ...je, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
    );
  }

  uow.update('commercial_sales_invoices', invoice.id, {
    lines: computed.lines,
    subtotal: computed.subtotal,
    lineDiscountTotal: computed.lineDiscountTotal,
    headerDiscount: computed.headerDiscount,
    taxTotal: computed.taxTotal,
    additionalFees: computed.additionalFees,
    netTotal: computed.netTotal,
    paidAmount: computed.paidAmount,
    remainingAmount: computed.remainingAmount,
    totalCogs: computed.totalCogs,
    grossProfit: computed.grossProfit,
    profitMarginPercent: computed.profitMarginPercent,
    status: 'posted',
    isPosted: true,
    journalEntryId,
    updatedAt: repo.serverNow(),
  });

  try {
    await uow.commit();
    await recordAuditLog({
      action: 'POST_COMMERCIAL_SALES_INVOICE',
      entityType: 'commercial_sales_invoices',
      entityId: invoice.id,
      summary: `ترحيل فاتورة مبيعات تجارية #${invoice.invoiceNo} بقيمة ${computed.netTotal} (الربح: ${computed.grossProfit})`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `commercial_sales_invoices/${invoice.id}`);
  }
}

export async function reverseCommercialSalesInvoice(
  invoiceOrId: CommercialSalesInvoice | string,
  reason?: string
) {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  const id = typeof invoiceOrId === 'string' ? invoiceOrId : invoiceOrId.id;
  const fresh = await repo.getById<CommercialSalesInvoice>('commercial_sales_invoices', id);
  const invoice = fresh || (typeof invoiceOrId === 'string' ? null : invoiceOrId);
  if (!invoice || !invoice.isPosted || invoice.status !== 'posted') {
    throw new Error('يمكن عكس فواتير المبيعات التجارية المرحّلة فقط.');
  }

  const tenantOrgId = invoice.orgId || getActiveOrgId();
  const branchId = invoice.branchId || getActiveBranchId();
  const uow = repo.createUnitOfWork();

  if (invoice.journalEntryId) {
    const origJe = await repo.getById<JournalEntry>('journal_entries', invoice.journalEntryId);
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
          orgId: tenantOrgId,
          branchId: branchId || undefined,
          entryNo: `${generateUniqueDocCode('REV')}-${origJe.entryNo}`,
          date: new Date().toISOString().slice(0, 10),
          type: 'adjustment',
          currencyCode: origJe.currencyCode,
          exchangeRate: origJe.exchangeRate,
          reference: invoice.invoiceNo,
          sourceType: 'commercial_sales',
          sourceId: invoice.id,
          description: `عكس فاتورة مبيعات تجارية #${invoice.invoiceNo}`,
          isPosted: true,
          status: 'posted',
          lines: revLines,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          createdBy: actor.uid,
          createdAt: repo.serverNow(),
          updatedAt: repo.serverNow(),
        })
      );
    }
  }

  if (!invoice.salesDeliveryId) {
    for (const line of invoice.lines) {
      const baseCost =
        line.unitCost > 0
          ? line.unitCost
          : line.baseQty > 0
            ? roundDecimal(line.cogsAmount / line.baseQty, 4)
            : 0;
      const layerId = generateId('layer');
      const layer: InventoryCostLayer = {
        id: layerId,
        date: new Date().toISOString().slice(0, 10),
        warehouseId: line.warehouseId || invoice.warehouseId,
        warehouseName: line.warehouseName || invoice.warehouseName,
        locationId: line.locationId,
        productId: line.productId,
        itemName: line.itemName,
        ownership: 'agency_owned',
        batchNo: line.batchNo || '',
        sourceType: 'sales_return',
        sourceId: invoice.id,
        sourceRef: invoice.invoiceNo,
        originalBaseQty: line.baseQty,
        remainingBaseQty: line.baseQty,
        unitCost: baseCost,
        allocatedExtraCostPerUnit: 0,
        totalValueRemaining: roundMoney(line.cogsAmount),
        currencyCode: invoice.currencyCode,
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

      const movId = generateId('mov');
      const mov: InventoryMovement = {
        id: movId,
        movementNo: `REV-CS-${invoice.invoiceNo}-${line.id.slice(-4)}`,
        date: new Date().toISOString().slice(0, 10),
        type: 'return',
        ownership: 'agency_owned',
        warehouse: line.warehouseName || invoice.warehouseName,
        warehouseId: line.warehouseId || invoice.warehouseId,
        locationId: line.locationId,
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
        unitCost: roundDecimal(baseCost * (line.conversionFactor || 1), 4),
        qualityStatus: 'available',
        costLayerId: layerId,
        sourceType: 'sales_invoice',
        sourceId: invoice.id,
        sourceRef: invoice.invoiceNo,
        notes: `استرجاع مخزون لعكس فاتورة مبيعات تجارية #${invoice.invoiceNo}`,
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
  }

  uow.update('commercial_sales_invoices', invoice.id, {
    status: 'reversed',
    isPosted: false,
    updatedAt: repo.serverNow(),
  });

  try {
    await uow.commit();
    await recordAuditLog({
      action: 'REVERSE_COMMERCIAL_SALES_INVOICE',
      entityType: 'commercial_sales_invoices',
      entityId: invoice.id,
      summary: `عكس فاتورة المبيعات التجارية #${invoice.invoiceNo}`,
      reason,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `commercial_sales_invoices/${invoice.id}`);
  }
}

export async function saveSalesReturn(ret: SalesReturn, isNew: boolean) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    const existing =
      (await repo.getById<Record<string, unknown>>('sales_returns', ret.id)) || {};
    if (existing.orgId && existing.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: مرتجع المبيعات لا ينتمي للشركة النشطة.');
    }
    if (existing.status === 'posted' || existing.status === 'reversed') {
      throw new Error('لا يمكن تعديل مرتجع مبيعات مرحّل.');
    }
    const [customer, wh] = await Promise.all([
      assertCreditBuyerForeignKey(ret.customerId, tenantOrgId, 'العميل'),
      assertForeignKey('warehouses', ret.warehouseId, tenantOrgId, 'المستودع') as Promise<
        Record<string, unknown>
      >,
    ]);
    await assertUniqueField(
      'sales_returns',
      tenantOrgId,
      'returnNo',
      ret.returnNo,
      ret.id,
      'رقم مرتجع المبيعات'
    );
    const warehouse = wh as unknown as Warehouse;
    const cleanLines = await normalizeCommercialSalesLines(tenantOrgId, ret.lines || [], warehouse);
    const computed = calculateCommercialSalesInvoiceTotals({ lines: cleanLines });

    await repo.upsert(
      'sales_returns',
      ret.id,
      stripUndefined({
        ...ret,
        customerName: String(customer.name || ret.customerName),
        warehouseName: warehouse.name || ret.warehouseName,
        exchangeRate: assertPositiveDecimal(ret.exchangeRate || 1, 'سعر الصرف', 4),
        lines: computed.lines,
        subtotal: computed.subtotal,
        taxTotal: computed.taxTotal,
        netTotal: computed.netTotal,
        totalCogsRestored: computed.totalCogs,
        isPosted: false,
        status: ret.status === 'approved' ? 'approved' : 'draft',
        orgId: tenantOrgId,
        branchId:
          (existing.branchId as string | undefined) || ret.branchId || branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: (existing.createdBy as string | undefined) || actor.uid,
        createdAt: existing.createdAt || repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: isNew ? 'CREATE_SALES_RETURN' : 'UPDATE_SALES_RETURN',
      entityType: 'sales_returns',
      entityId: ret.id,
      summary: `${isNew ? 'إنشاء' : 'تحديث'} مرتجع مبيعات ${ret.returnNo} للعميل ${String(customer.name)}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `sales_returns/${ret.id}`);
  }
}

export async function postSalesReturn(retOrId: SalesReturn | string) {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  const id = typeof retOrId === 'string' ? retOrId : retOrId.id;
  const fresh = await repo.getById<SalesReturn>('sales_returns', id);
  const ret = fresh || (typeof retOrId === 'string' ? null : retOrId);
  if (!ret) throw new Error('مرتجع المبيعات غير موجود.');
  if (ret.isPosted || ret.status === 'posted') {
    throw new Error('مرتجع المبيعات مرحّل مسبقاً.');
  }
  if (!ret.lines || ret.lines.length === 0) {
    throw new Error('لا يحتوي مرتجع المبيعات على أي أصناف.');
  }

  const tenantOrgId = ret.orgId || getActiveOrgId();
  const branchId = ret.branchId || getActiveBranchId();
  const settings = await getCompanySettingsForOrg(tenantOrgId);
  if (ret.refundMode === 'cash_refund') {
    await assertCashboxOrCollectorForeignKey(
      ret.cashboxId,
      tenantOrgId,
      settings.showCollectorsInCashboxes,
      'الصندوق'
    );
  }

  let origInvoice: CommercialSalesInvoice | null = null;
  if (ret.originalInvoiceId) {
    origInvoice = (await assertForeignKey(
      'commercial_sales_invoices',
      ret.originalInvoiceId,
      tenantOrgId,
      'فاتورة المبيعات الأصلية'
    )) as unknown as CommercialSalesInvoice;
    if (!origInvoice.isPosted || origInvoice.status !== 'posted') {
      throw new Error('يمكن تسجيل مرتجع على فواتير المبيعات المرحّلة فقط.');
    }
    const priorRets = await repo.listByOrg<SalesReturn>('sales_returns', tenantOrgId, [
      { field: 'originalInvoiceId', op: '==', value: origInvoice.id },
    ]);
    const soldByProd = new Map<string, number>();
    for (const sl of origInvoice.lines || []) {
      soldByProd.set(sl.productId, roundDecimal((soldByProd.get(sl.productId) || 0) + sl.baseQty, 4));
    }
    const returnedByProd = new Map<string, number>();
    for (const pr of priorRets) {
      if (!pr.deletedAt && pr.isPosted && pr.status === 'posted' && pr.id !== ret.id) {
        for (const rl of pr.lines || []) {
          returnedByProd.set(rl.productId, roundDecimal((returnedByProd.get(rl.productId) || 0) + rl.baseQty, 4));
        }
      }
    }
    for (const rl of ret.lines) {
      const soldMax = soldByProd.get(rl.productId) || 0;
      const prevRet = returnedByProd.get(rl.productId) || 0;
      if (prevRet + rl.baseQty > soldMax + 0.001) {
        throw new Error(
          `كمية المرتجع للصنف "${rl.itemName}" (${prevRet + rl.baseQty}) تتجاوز الكمية المباعة في الفاتورة #${origInvoice.invoiceNo} (${soldMax}).`
        );
      }
    }
  }

  const items = await repo.listByOrg<ProduceItem>('produce_items', tenantOrgId);
  const itemMap = new Map(items.filter((i) => !i.deletedAt).map((i) => [i.id, i]));
  const accounts = await resolveCommercialAccountMap(tenantOrgId, settings, ret.cashboxId);
  const uow = repo.createUnitOfWork();

  let saleableRestoredCost = 0;
  let damagedLossCost = 0;
  const updatedLines: CommercialSalesLine[] = [];

  for (const line of ret.lines) {
    const prod = itemMap.get(line.productId);
    const origLine = origInvoice?.lines.find((ol) => ol.productId === line.productId);
    const baseCost =
      line.unitCost > 0
        ? line.unitCost
        : origLine && origLine.unitCost > 0
          ? origLine.unitCost
          : Number(prod?.defaultPurchasePrice) || 0;
    const costAmount = roundMoney(line.baseQty * baseCost);
    const condition = line.deliveryCondition || 'saleable';
    let layerId: string | undefined;

    if (condition === 'saleable') {
      saleableRestoredCost = roundMoney(saleableRestoredCost + costAmount);
      layerId = generateId('layer');
      const layer: InventoryCostLayer = {
        id: layerId,
        date: ret.date,
        warehouseId: line.warehouseId || ret.warehouseId,
        warehouseName: line.warehouseName || ret.warehouseName,
        locationId: line.locationId,
        productId: line.productId,
        itemName: line.itemName,
        ownership: 'agency_owned',
        batchNo: line.batchNo || '',
        sourceType: 'sales_return',
        sourceId: ret.id,
        sourceRef: ret.returnNo,
        originalBaseQty: line.baseQty,
        remainingBaseQty: line.baseQty,
        unitCost: baseCost,
        allocatedExtraCostPerUnit: 0,
        totalValueRemaining: costAmount,
        currencyCode: ret.currencyCode,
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
    } else {
      damagedLossCost = roundMoney(damagedLossCost + costAmount);
    }

    const movId = generateId('mov');
    const mov: InventoryMovement = {
      id: movId,
      movementNo: `SR-${ret.returnNo}-${line.id.slice(-4)}`,
      date: ret.date,
      type: 'return',
      ownership: 'agency_owned',
      warehouse: line.warehouseName || ret.warehouseName,
      warehouseId: line.warehouseId || ret.warehouseId,
      locationId: line.locationId,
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
      unitCost: roundDecimal(baseCost * (line.conversionFactor || 1), 4),
      qualityStatus: condition === 'damaged' ? 'damaged' : 'available',
      costLayerId: layerId,
      sourceType: 'sales_return',
      sourceId: ret.id,
      sourceRef: ret.returnNo,
      notes: `مرتجع مبيعات تجارية (${condition === 'damaged' ? 'تالف' : 'صالح'}) #${ret.returnNo} - ${ret.customerName}`,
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

    updatedLines.push(
      calculateCommercialSalesLineTotals({ ...line, unitCost: baseCost, cogsAmount: costAmount })
    );
  }

  const totalCogsRestored = roundMoney(saleableRestoredCost + damagedLossCost);
  const nextRet: SalesReturn = { ...ret, lines: updatedLines, totalCogsRestored };

  let journalEntryId: string | undefined;
  const je = computeSalesReturnPostingEntry({
    ret: nextRet,
    accounts,
    saleableRestoredCost,
    damagedLossCost,
    createdBy: actor.uid,
  });
  if (je) {
    const bal = calculateJournalBalance(je.lines, je.exchangeRate);
    if (!bal.isBalanced) {
      throw new Error(`قيد مرتجع المبيعات غير متوازن (الفرق: ${bal.diff}).`);
    }
    journalEntryId = je.id;
    uow.set(
      'journal_entries',
      je.id,
      stripUndefined({ ...je, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
    );
  }

  uow.update('sales_returns', ret.id, {
    lines: updatedLines,
    totalCogsRestored,
    status: 'posted',
    isPosted: true,
    journalEntryId,
    updatedAt: repo.serverNow(),
  });

  try {
    await uow.commit();
    await recordAuditLog({
      action: 'POST_SALES_RETURN',
      entityType: 'sales_returns',
      entityId: ret.id,
      summary: `ترحيل مرتجع المبيعات التجارية #${ret.returnNo} بقيمة ${ret.netTotal}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `sales_returns/${ret.id}`);
  }
}

export { calculateInvoiceTotals, toBaseQuantity };
