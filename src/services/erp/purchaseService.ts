import { OperationType } from '../../lib/firebase';
import { getActiveRepository } from '../../repositories';
import {
  GoodsReceipt,
  InventoryCostLayer,
  InventoryMovement,
  MeasureUnit,
  ProduceItem,
  ProductUnitConversion,
  PurchaseInvoice,
  PurchaseLineBase,
  PurchaseOrder,
  PurchaseRequest,
  PurchaseReturn,
  StockReservation,
  SupplierNote,
  Warehouse,
} from '../../types/accounting';
import {
  calculatePurchaseInvoiceTotals,
  calculatePurchaseLineTotals,
  computeGoodsReceiptPostingEntry,
  computePurchaseInvoicePostingEntry,
  computePurchaseReturnPostingEntry,
  computeSupplierNotePostingEntry,
  computeWarehouseStockPositions,
  consumeCommercialStockCost,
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
  rethrowServiceError,
  stripUndefined,
} from './tenant';
import { resolveCommercialAccountMap } from './warehouseService';

async function normalizePurchaseLines(
  orgId: string,
  rawLines: PurchaseLineBase[],
  defaultWarehouse?: Warehouse
): Promise<PurchaseLineBase[]> {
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
    return calculatePurchaseLineTotals({
      ...line,
      itemName: prod?.name || line.itemName,
      unit: line.unit || prod?.defaultUnit || baseUnit,
      baseUnit,
      conversionFactor: usedFactor,
      qty: assertPositiveDecimal(line.qty, `كمية الصنف (${prod?.name || line.itemName})`, 4),
      unitPrice: assertNonNegativeDecimal(line.unitPrice, `سعر الصنف (${prod?.name || line.itemName})`, 2),
      warehouseId: line.warehouseId || defaultWarehouse?.id,
      warehouseName: line.warehouseName || defaultWarehouse?.name,
    });
  });
}

export async function savePurchaseRequest(req: PurchaseRequest, isNew: boolean) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    const existing =
      (await repo.getById<Record<string, unknown>>('purchase_requests', req.id)) || {};
    if (existing.orgId && existing.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: طلب الشراء لا ينتمي للشركة النشطة.');
    }
    const wh = (await assertForeignKey(
      'warehouses',
      req.warehouseId,
      tenantOrgId,
      'المستودع'
    )) as unknown as Warehouse;
    await assertUniqueField(
      'purchase_requests',
      tenantOrgId,
      'requestNo',
      req.requestNo,
      req.id,
      'رقم طلب الشراء'
    );
    const cleanLines = await normalizePurchaseLines(tenantOrgId, req.lines || [], wh);

    await repo.upsert(
      'purchase_requests',
      req.id,
      stripUndefined({
        ...req,
        warehouseName: wh.name || req.warehouseName,
        lines: cleanLines,
        status: req.status || 'draft',
        orgId: tenantOrgId,
        branchId:
          (existing.branchId as string | undefined) || req.branchId || branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: (existing.createdBy as string | undefined) || actor.uid,
        createdAt: existing.createdAt || repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: isNew ? 'CREATE_PURCHASE_REQUEST' : 'UPDATE_PURCHASE_REQUEST',
      entityType: 'purchase_requests',
      entityId: req.id,
      summary: `${isNew ? 'إنشاء' : 'تحديث'} طلب شراء ${req.requestNo}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `purchase_requests/${req.id}`);
  }
}

export async function transitionPurchaseRequest(
  requestId: string,
  nextStatus: PurchaseRequest['status'],
  reason?: string
) {
  const repo = getActiveRepository();
  const tenantOrgId = getActiveOrgId();
  const req = await repo.getById<PurchaseRequest>('purchase_requests', requestId);
  if (!req || req.orgId !== tenantOrgId || req.deletedAt) {
    throw new Error('طلب الشراء غير موجود.');
  }
  try {
    await repo.updateFields('purchase_requests', requestId, {
      status: nextStatus,
      updatedAt: repo.serverNow(),
    });
    await recordAuditLog({
      action: `PURCHASE_REQUEST_${nextStatus.toUpperCase()}`,
      entityType: 'purchase_requests',
      entityId: requestId,
      summary: `تغيير حالة طلب الشراء ${req.requestNo} إلى ${nextStatus}`,
      reason,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.UPDATE, `purchase_requests/${requestId}`);
  }
}

export async function savePurchaseOrder(order: PurchaseOrder, isNew: boolean) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    const existing =
      (await repo.getById<Record<string, unknown>>('purchase_orders', order.id)) || {};
    if (existing.orgId && existing.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: أمر الشراء لا ينتمي للشركة النشطة.');
    }
    if (existing.status === 'received' || existing.status === 'closed') {
      throw new Error('لا يمكن تعديل أمر شراء مستلم بالكامل أو مغلق.');
    }
    const [supplier, wh] = await Promise.all([
      assertForeignKey('farmers', order.supplierId, tenantOrgId, 'المورد'),
      assertForeignKey('warehouses', order.warehouseId, tenantOrgId, 'المستودع') as Promise<
        Record<string, unknown>
      >,
    ]);
    await assertUniqueField(
      'purchase_orders',
      tenantOrgId,
      'orderNo',
      order.orderNo,
      order.id,
      'رقم أمر الشراء'
    );

    const warehouse = wh as unknown as Warehouse;
    const cleanLines = await normalizePurchaseLines(tenantOrgId, order.lines || [], warehouse);
    const totals = calculatePurchaseInvoiceTotals({ lines: cleanLines });

    await repo.upsert(
      'purchase_orders',
      order.id,
      stripUndefined({
        ...order,
        supplierName: String(supplier.name || order.supplierName),
        warehouseName: warehouse.name || order.warehouseName,
        exchangeRate: assertPositiveDecimal(order.exchangeRate || 1, 'سعر الصرف', 4),
        lines: totals.lines,
        subtotal: totals.subtotal,
        discountTotal: totals.discountTotal,
        taxTotal: totals.taxTotal,
        netTotal: totals.netTotal,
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
      action: isNew ? 'CREATE_PURCHASE_ORDER' : 'UPDATE_PURCHASE_ORDER',
      entityType: 'purchase_orders',
      entityId: order.id,
      summary: `${isNew ? 'إنشاء' : 'تحديث'} أمر شراء ${order.orderNo} للمورد ${String(supplier.name)}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `purchase_orders/${order.id}`);
  }
}

export async function approvePurchaseOrder(orderId: string) {
  const repo = getActiveRepository();
  const tenantOrgId = getActiveOrgId();
  const order = await repo.getById<PurchaseOrder>('purchase_orders', orderId);
  if (!order || order.orgId !== tenantOrgId || order.deletedAt) {
    throw new Error('أمر الشراء غير موجود.');
  }
  if (order.status !== 'draft' && order.status !== 'pending_review') {
    throw new Error('يمكن اعتماد أوامر الشراء من حالة مسودة أو بانتظار المراجعة فقط.');
  }
  try {
    await repo.updateFields('purchase_orders', orderId, {
      status: 'approved',
      updatedAt: repo.serverNow(),
    });
    await recordAuditLog({
      action: 'APPROVE_PURCHASE_ORDER',
      entityType: 'purchase_orders',
      entityId: orderId,
      summary: `اعتماد أمر الشراء ${order.orderNo} بقيمة ${order.netTotal}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.UPDATE, `purchase_orders/${orderId}`);
  }
}

export async function saveGoodsReceipt(receipt: GoodsReceipt, isNew: boolean) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    const existing =
      (await repo.getById<Record<string, unknown>>('goods_receipts', receipt.id)) || {};
    if (existing.orgId && existing.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: إذن الاستلام لا ينتمي للشركة النشطة.');
    }
    if (existing.status === 'posted' || existing.status === 'reversed') {
      throw new Error('لا يمكن تعديل إذن استلام مخزني مرحّل.');
    }
    const [supplier, wh] = await Promise.all([
      assertForeignKey('farmers', receipt.supplierId, tenantOrgId, 'المورد'),
      assertForeignKey('warehouses', receipt.warehouseId, tenantOrgId, 'المستودع') as Promise<
        Record<string, unknown>
      >,
    ]);
    await assertUniqueField(
      'goods_receipts',
      tenantOrgId,
      'receiptNo',
      receipt.receiptNo,
      receipt.id,
      'رقم إذن الاستلام'
    );
    const warehouse = wh as unknown as Warehouse;
    const cleanLines = await normalizePurchaseLines(tenantOrgId, receipt.lines || [], warehouse);
    const totalAmount = roundMoney(cleanLines.reduce((s, l) => s + l.lineTotal, 0));

    await repo.upsert(
      'goods_receipts',
      receipt.id,
      stripUndefined({
        ...receipt,
        supplierName: String(supplier.name || receipt.supplierName),
        warehouseName: warehouse.name || receipt.warehouseName,
        exchangeRate: assertPositiveDecimal(receipt.exchangeRate || 1, 'سعر الصرف', 4),
        lines: cleanLines,
        totalAmount,
        isPosted: false,
        status: receipt.status === 'approved' ? 'approved' : 'draft',
        orgId: tenantOrgId,
        branchId:
          (existing.branchId as string | undefined) || receipt.branchId || branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: (existing.createdBy as string | undefined) || actor.uid,
        createdAt: existing.createdAt || repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: isNew ? 'CREATE_GOODS_RECEIPT' : 'UPDATE_GOODS_RECEIPT',
      entityType: 'goods_receipts',
      entityId: receipt.id,
      summary: `${isNew ? 'إنشاء' : 'تحديث'} إذن استلام مخزني ${receipt.receiptNo} من ${String(supplier.name)}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `goods_receipts/${receipt.id}`);
  }
}

export async function postGoodsReceipt(receiptOrId: GoodsReceipt | string) {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  const id = typeof receiptOrId === 'string' ? receiptOrId : receiptOrId.id;
  const fresh = await repo.getById<GoodsReceipt>('goods_receipts', id);
  const receipt = fresh || (typeof receiptOrId === 'string' ? null : receiptOrId);
  if (!receipt) throw new Error('إذن الاستلام غير موجود.');
  if (receipt.isPosted || receipt.status === 'posted') {
    throw new Error('إذن الاستلام مرحّل مسبقاً.');
  }
  if (!receipt.lines || receipt.lines.length === 0) {
    throw new Error('لا يحتوي إذن الاستلام على أي أصناف.');
  }

  const tenantOrgId = receipt.orgId || getActiveOrgId();
  const branchId = receipt.branchId || getActiveBranchId();
  await Promise.all([
    assertForeignKey('farmers', receipt.supplierId, tenantOrgId, 'المورد'),
    assertForeignKey('warehouses', receipt.warehouseId, tenantOrgId, 'المستودع'),
  ]);

  let linkedOrder: PurchaseOrder | null = null;
  let allReceiptsForOrder: GoodsReceipt[] = [];
  if (receipt.purchaseOrderId) {
    linkedOrder = (await assertForeignKey(
      'purchase_orders',
      receipt.purchaseOrderId,
      tenantOrgId,
      'أمر الشراء'
    )) as unknown as PurchaseOrder;
    const allGrns = await repo.listByOrg<GoodsReceipt>('goods_receipts', tenantOrgId, [
      { field: 'purchaseOrderId', op: '==', value: receipt.purchaseOrderId },
    ]);
    allReceiptsForOrder = allGrns.filter(
      (g) => !g.deletedAt && g.isPosted && g.status === 'posted' && g.id !== receipt.id
    );
    const orderedByProd = new Map<string, number>();
    for (const ol of linkedOrder.lines || []) {
      orderedByProd.set(ol.productId, roundDecimal((orderedByProd.get(ol.productId) || 0) + ol.baseQty, 4));
    }
    const receivedByProd = new Map<string, number>();
    for (const g of allReceiptsForOrder) {
      for (const gl of g.lines || []) {
        receivedByProd.set(gl.productId, roundDecimal((receivedByProd.get(gl.productId) || 0) + gl.baseQty, 4));
      }
    }
    for (const rl of receipt.lines) {
      const maxAllowed = orderedByProd.get(rl.productId);
      if (maxAllowed !== undefined) {
        const prev = receivedByProd.get(rl.productId) || 0;
        if (prev + rl.baseQty > maxAllowed + 0.001) {
          throw new Error(
            `الكمية المستلمة للصنف "${rl.itemName}" (${prev + rl.baseQty}) تتجاوز الكمية المطلوبة في أمر الشراء #${linkedOrder.orderNo} (${maxAllowed}).`
          );
        }
      }
    }
  }

  const settings = await getCompanySettingsForOrg(tenantOrgId);
  const accounts = await resolveCommercialAccountMap(tenantOrgId, settings);
  const uow = repo.createUnitOfWork();

  for (const line of receipt.lines) {
    const qStatus = line.qualityStatus || 'available';
    const baseUnitCost =
      line.baseQty > 0 ? roundDecimal(line.lineTotal / line.baseQty, 4) : 0;
    let layerId: string | undefined;
    if (qStatus === 'available') {
      layerId = generateId('layer');
      const layer: InventoryCostLayer = {
        id: layerId,
        date: receipt.date,
        warehouseId: line.warehouseId || receipt.warehouseId,
        warehouseName: line.warehouseName || receipt.warehouseName,
        locationId: line.locationId,
        productId: line.productId,
        itemName: line.itemName,
        ownership: 'agency_owned',
        batchNo: line.batchNo || '',
        expiryDate: line.expiryDate,
        sourceType: 'purchase_receipt',
        sourceId: receipt.id,
        sourceRef: receipt.receiptNo,
        originalBaseQty: line.baseQty,
        remainingBaseQty: line.baseQty,
        unitCost: baseUnitCost,
        allocatedExtraCostPerUnit: 0,
        totalValueRemaining: roundMoney(line.lineTotal),
        currencyCode: receipt.currencyCode,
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

    const movId = generateId('mov');
    const mov: InventoryMovement = {
      id: movId,
      movementNo: `GRN-${receipt.receiptNo}-${line.id.slice(-4)}`,
      date: receipt.date,
      type: 'receive',
      ownership: 'agency_owned',
      warehouse: line.warehouseName || receipt.warehouseName,
      warehouseId: line.warehouseId || receipt.warehouseId,
      locationId: line.locationId,
      batchNo: line.batchNo || '',
      expiryDate: line.expiryDate,
      item: line.itemName,
      productId: line.productId,
      unit: line.unit,
      baseUnit: line.baseUnit,
      conversionFactor: line.conversionFactor,
      qtyIn: line.qty,
      qtyOut: 0,
      baseQtyIn: line.baseQty,
      baseQtyOut: 0,
      unitCost: roundDecimal(baseUnitCost * (line.conversionFactor || 1), 4),
      qualityStatus: qStatus,
      costLayerId: layerId,
      farmerId: receipt.supplierId,
      farmerName: receipt.supplierName,
      sourceType: 'purchase_receipt',
      sourceId: receipt.id,
      sourceRef: receipt.receiptNo,
      notes: `استلام بضاعة تجارية #${receipt.receiptNo} من ${receipt.supplierName}`,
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
  const je = computeGoodsReceiptPostingEntry({
    receipt,
    accounts,
    createdBy: actor.uid,
  });
  if (je) {
    const bal = calculateJournalBalance(je.lines, je.exchangeRate);
    if (!bal.isBalanced) {
      throw new Error(`قيد الاستلام المخزني غير متوازن (الفرق: ${bal.diff}).`);
    }
    journalEntryId = je.id;
    uow.set(
      'journal_entries',
      je.id,
      stripUndefined({ ...je, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
    );
  }

  if (linkedOrder) {
    const receivedMap = new Map<string, number>();
    for (const g of [...allReceiptsForOrder, receipt]) {
      for (const gl of g.lines || []) {
        receivedMap.set(gl.productId, roundDecimal((receivedMap.get(gl.productId) || 0) + gl.baseQty, 4));
      }
    }
    const fullyReceived = (linkedOrder.lines || []).every(
      (ol) => (receivedMap.get(ol.productId) || 0) + 0.0001 >= ol.baseQty
    );
    uow.update('purchase_orders', linkedOrder.id, {
      status: fullyReceived ? 'received' : 'partially_received',
      updatedAt: repo.serverNow(),
    });
  }

  uow.update('goods_receipts', receipt.id, {
    status: 'posted',
    isPosted: true,
    journalEntryId,
    updatedAt: repo.serverNow(),
  });

  try {
    await uow.commit();
    await recordAuditLog({
      action: 'POST_GOODS_RECEIPT',
      entityType: 'goods_receipts',
      entityId: receipt.id,
      summary: `ترحيل إذن الاستلام المخزني ${receipt.receiptNo} بقيمة ${receipt.totalAmount}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `goods_receipts/${receipt.id}`);
  }
}

async function assertNoDuplicateSupplierInvoice(
  orgId: string,
  supplierId: string,
  supplierInvoiceNo: string,
  excludeInvoiceId?: string
) {
  const cleanNo = supplierInvoiceNo ? supplierInvoiceNo.trim() : '';
  if (!cleanNo) return;
  const rows = await getActiveRepository().listByOrg<PurchaseInvoice>('purchase_invoices', orgId, [
    { field: 'supplierInvoiceNo', op: '==', value: cleanNo },
  ]);
  const conflict = rows.find(
    (r) =>
      !r.deletedAt &&
      r.id !== excludeInvoiceId &&
      r.supplierId === supplierId &&
      r.status !== 'cancelled' &&
      r.status !== 'reversed'
  );
  if (conflict) {
    throw new Error(
      `قيد تكرار فاتورة المورد: رقم فاتورة المورد (${cleanNo}) مسجل مسبقاً لنفس المورد في فاتورة الشراء رقم (${conflict.invoiceNo}).`
    );
  }
}

export async function savePurchaseInvoice(invoice: PurchaseInvoice, isNew: boolean) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    const existing =
      (await repo.getById<Record<string, unknown>>('purchase_invoices', invoice.id)) || {};
    if (existing.orgId && existing.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: فاتورة الشراء لا تنتمي للشركة النشطة.');
    }
    if (existing.status === 'posted' || existing.status === 'reversed') {
      throw new Error('لا يمكن تعديل فاتورة شراء مرحّلة أو معكوسة.');
    }
    const [supplier, wh, settings] = await Promise.all([
      assertForeignKey('farmers', invoice.supplierId, tenantOrgId, 'المورد التجاري'),
      assertForeignKey('warehouses', invoice.warehouseId, tenantOrgId, 'المستودع') as Promise<
        Record<string, unknown>
      >,
      getCompanySettingsForOrg(tenantOrgId),
    ]);
    await assertUniqueField(
      'purchase_invoices',
      tenantOrgId,
      'invoiceNo',
      invoice.invoiceNo,
      invoice.id,
      'رقم فاتورة المشتريات'
    );
    await assertNoDuplicateSupplierInvoice(
      tenantOrgId,
      invoice.supplierId,
      invoice.supplierInvoiceNo,
      invoice.id
    );
    if (invoice.idempotencyKey) {
      await assertUniqueField(
        'purchase_invoices',
        tenantOrgId,
        'idempotencyKey',
        invoice.idempotencyKey,
        invoice.id,
        'مفتاح منع التكرار'
      );
    }

    const warehouse = wh as unknown as Warehouse;
    const cleanLines = await normalizePurchaseLines(tenantOrgId, invoice.lines || [], warehouse);
    const paidInput =
      invoice.paymentType === 'آجل'
        ? 0
        : assertNonNegativeDecimal(invoice.paidAmount, 'المبلغ المدفوع', 2);

    const computed = calculatePurchaseInvoiceTotals({
      lines: cleanLines,
      additionalExpenses: invoice.additionalExpenses || [],
      defaultAllocationMethod: invoice.expenseAllocationMethod || 'value',
      paidAmount: paidInput,
    });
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
      'purchase_invoices',
      invoice.id,
      stripUndefined({
        ...invoice,
        supplierName: String(supplier.name || invoice.supplierName),
        warehouseName: warehouse.name || invoice.warehouseName,
        exchangeRate: assertPositiveDecimal(invoice.exchangeRate || 1, 'سعر الصرف', 4),
        lines: computed.lines,
        subtotal: computed.subtotal,
        discountTotal: computed.discountTotal,
        taxTotal: computed.taxTotal,
        additionalExpensesTotal: computed.additionalExpensesTotal,
        netTotal: computed.netTotal,
        paidAmount: finalPaid,
        remainingAmount: finalRemaining,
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
      action: isNew ? 'CREATE_PURCHASE_INVOICE' : 'UPDATE_PURCHASE_INVOICE',
      entityType: 'purchase_invoices',
      entityId: invoice.id,
      summary: `${isNew ? 'إنشاء' : 'تحديث'} فاتورة مشتريات ${invoice.invoiceNo} - ${String(supplier.name)}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `purchase_invoices/${invoice.id}`);
  }
}

export async function postPurchaseInvoice(invoiceOrId: PurchaseInvoice | string) {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  const id = typeof invoiceOrId === 'string' ? invoiceOrId : invoiceOrId.id;
  const fresh = await repo.getById<PurchaseInvoice>('purchase_invoices', id);
  const invoice = fresh || (typeof invoiceOrId === 'string' ? null : invoiceOrId);
  if (!invoice) throw new Error('فاتورة المشتريات غير موجودة.');
  if (invoice.isPosted || invoice.status === 'posted') {
    throw new Error('فاتورة المشتريات مرحّلة مسبقاً.');
  }
  if (invoice.status === 'reversed' || invoice.status === 'cancelled') {
    throw new Error('لا يمكن ترحيل فاتورة شراء معكوسة أو ملغاة.');
  }
  if (!invoice.lines || invoice.lines.length === 0) {
    throw new Error('لا تحتوي فاتورة المشتريات على أي أصناف.');
  }

  const tenantOrgId = invoice.orgId || getActiveOrgId();
  const branchId = invoice.branchId || getActiveBranchId();
  const [settings] = await Promise.all([
    getCompanySettingsForOrg(tenantOrgId),
    assertForeignKey('farmers', invoice.supplierId, tenantOrgId, 'المورد'),
    assertForeignKey('warehouses', invoice.warehouseId, tenantOrgId, 'المستودع'),
  ]);
  await assertNoDuplicateSupplierInvoice(
    tenantOrgId,
    invoice.supplierId,
    invoice.supplierInvoiceNo,
    invoice.id
  );

  if (settings.requireGrnBeforePurchaseInvoice && !invoice.goodsReceiptId) {
    throw new Error('سياسة الشركة تتطلب ربط فاتورة المشتريات بإذن استلام مخزني (GRN) قبل الترحيل.');
  }

  let linkedGrn: GoodsReceipt | null = null;
  if (invoice.goodsReceiptId) {
    linkedGrn = (await assertForeignKey(
      'goods_receipts',
      invoice.goodsReceiptId,
      tenantOrgId,
      'إذن الاستلام المخزني'
    )) as unknown as GoodsReceipt;
    if (!linkedGrn.isPosted || linkedGrn.status !== 'posted') {
      throw new Error('يجب ترحيل إذن الاستلام المخزني المرتبط أولاً قبل ترحيل الفاتورة.');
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

  const computed = calculatePurchaseInvoiceTotals({
    lines: invoice.lines,
    additionalExpenses: invoice.additionalExpenses || [],
    defaultAllocationMethod: invoice.expenseAllocationMethod || 'value',
    paidAmount: paidCash,
  });
  const updatedInvoice: PurchaseInvoice = {
    ...invoice,
    lines: computed.lines,
    subtotal: computed.subtotal,
    discountTotal: computed.discountTotal,
    taxTotal: computed.taxTotal,
    additionalExpensesTotal: computed.additionalExpensesTotal,
    netTotal: computed.netTotal,
    paidAmount: computed.paidAmount,
    remainingAmount: computed.remainingAmount,
  };

  const accounts = await resolveCommercialAccountMap(tenantOrgId, settings, invoice.cashboxId);
  const uow = repo.createUnitOfWork();

  if (linkedGrn) {
    // Do NOT duplicate stock movements; capitalize additional expenses onto linked GRN layers & movements if > 0
    if (computed.additionalExpensesTotal > 0) {
      const [existingLayers, existingMovs] = await Promise.all([
        repo.listByOrg<InventoryCostLayer>('inventory_cost_layers', tenantOrgId, [
          { field: 'sourceId', op: '==', value: linkedGrn.id },
        ]),
        repo.listByOrg<InventoryMovement>('inventory_movements', tenantOrgId, [
          { field: 'sourceId', op: '==', value: linkedGrn.id },
        ]),
      ]);
      for (const line of computed.lines) {
        const extra = Number(line.allocatedExtraCost) || 0;
        if (extra <= 0 || line.baseQty <= 0) continue;
        const extraPerBaseUnit = roundDecimal(extra / line.baseQty, 4);
        const layer = existingLayers.find(
          (l) => !l.deletedAt && l.productId === line.productId && l.remainingBaseQty > 0
        );
        if (layer) {
          const nextExtra = roundDecimal((layer.allocatedExtraCostPerUnit || 0) + extraPerBaseUnit, 4);
          const nextVal = roundMoney(
            layer.remainingBaseQty * ((layer.unitCost || 0) + nextExtra)
          );
          uow.update('inventory_cost_layers', layer.id, {
            allocatedExtraCostPerUnit: nextExtra,
            totalValueRemaining: nextVal,
            updatedAt: repo.serverNow(),
          });
        }
        const mov = existingMovs.find(
          (m) => !m.deletedAt && m.productId === line.productId && (Number(m.qtyIn) || 0) > 0
        );
        if (mov) {
          const factor = Number(mov.conversionFactor) > 0 ? Number(mov.conversionFactor) : 1;
          const nextMovUnitCost = roundDecimal(
            ((Number(mov.unitCost) || 0) / factor + extraPerBaseUnit) * factor,
            4
          );
          uow.update('inventory_movements', mov.id, {
            unitCost: nextMovUnitCost,
            updatedAt: repo.serverNow(),
          });
        }
      }
    }
  } else {
    for (const line of computed.lines) {
      const qStatus = line.qualityStatus || 'available';
      const baseUnitCost =
        line.effectiveUnitCost && line.effectiveUnitCost > 0
          ? line.effectiveUnitCost
          : line.baseQty > 0
            ? roundDecimal((line.lineTotal + (line.allocatedExtraCost || 0)) / line.baseQty, 4)
            : 0;
      const lineTotalWithExtra = roundMoney(line.lineTotal + (line.allocatedExtraCost || 0));
      let layerId: string | undefined;

      if (qStatus === 'available') {
        layerId = generateId('layer');
        const layer: InventoryCostLayer = {
          id: layerId,
          date: invoice.date,
          warehouseId: line.warehouseId || invoice.warehouseId,
          warehouseName: line.warehouseName || invoice.warehouseName,
          locationId: line.locationId,
          productId: line.productId,
          itemName: line.itemName,
          ownership: 'agency_owned',
          batchNo: line.batchNo || '',
          expiryDate: line.expiryDate,
          sourceType: 'purchase_invoice',
          sourceId: invoice.id,
          sourceRef: invoice.invoiceNo,
          originalBaseQty: line.baseQty,
          remainingBaseQty: line.baseQty,
          unitCost:
            line.baseQty > 0 ? roundDecimal(line.lineTotal / line.baseQty, 4) : baseUnitCost,
          allocatedExtraCostPerUnit:
            line.baseQty > 0
              ? roundDecimal((line.allocatedExtraCost || 0) / line.baseQty, 4)
              : 0,
          totalValueRemaining: lineTotalWithExtra,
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
      }

      const movId = generateId('mov');
      const mov: InventoryMovement = {
        id: movId,
        movementNo: `PI-${invoice.invoiceNo}-${line.id.slice(-4)}`,
        date: invoice.date,
        type: 'receive',
        ownership: 'agency_owned',
        warehouse: line.warehouseName || invoice.warehouseName,
        warehouseId: line.warehouseId || invoice.warehouseId,
        locationId: line.locationId,
        batchNo: line.batchNo || '',
        expiryDate: line.expiryDate,
        item: line.itemName,
        productId: line.productId,
        unit: line.unit,
        baseUnit: line.baseUnit,
        conversionFactor: line.conversionFactor,
        qtyIn: line.qty,
        qtyOut: 0,
        baseQtyIn: line.baseQty,
        baseQtyOut: 0,
        unitCost: roundDecimal(baseUnitCost * (line.conversionFactor || 1), 4),
        qualityStatus: qStatus,
        costLayerId: layerId,
        farmerId: invoice.supplierId,
        farmerName: invoice.supplierName,
        sourceType: 'purchase_invoice',
        sourceId: invoice.id,
        sourceRef: invoice.invoiceNo,
        notes: `توريد مخزني فاتورة شراء مباشر #${invoice.invoiceNo} - ${invoice.supplierName}`,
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

  let journalEntryId: string | undefined;
  const je = computePurchaseInvoicePostingEntry({
    invoice: updatedInvoice,
    accounts,
    hasLinkedPostedGrn: Boolean(linkedGrn),
    createdBy: actor.uid,
  });
  if (je) {
    const bal = calculateJournalBalance(je.lines, je.exchangeRate);
    if (!bal.isBalanced) {
      throw new Error(`قيد فاتورة المشتريات غير متوازن (الفرق: ${bal.diff}).`);
    }
    journalEntryId = je.id;
    uow.set(
      'journal_entries',
      je.id,
      stripUndefined({ ...je, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
    );
  }

  uow.update('purchase_invoices', invoice.id, {
    lines: computed.lines,
    subtotal: computed.subtotal,
    discountTotal: computed.discountTotal,
    taxTotal: computed.taxTotal,
    additionalExpensesTotal: computed.additionalExpensesTotal,
    netTotal: computed.netTotal,
    paidAmount: computed.paidAmount,
    remainingAmount: computed.remainingAmount,
    status: 'posted',
    isPosted: true,
    journalEntryId,
    updatedAt: repo.serverNow(),
  });

  try {
    await uow.commit();
    await recordAuditLog({
      action: 'POST_PURCHASE_INVOICE',
      entityType: 'purchase_invoices',
      entityId: invoice.id,
      summary: `ترحيل فاتورة المشتريات #${invoice.invoiceNo} بقيمة ${computed.netTotal}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `purchase_invoices/${invoice.id}`);
  }
}

export async function reversePurchaseInvoice(invoiceOrId: PurchaseInvoice | string, reason?: string) {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  const id = typeof invoiceOrId === 'string' ? invoiceOrId : invoiceOrId.id;
  const fresh = await repo.getById<PurchaseInvoice>('purchase_invoices', id);
  const invoice = fresh || (typeof invoiceOrId === 'string' ? null : invoiceOrId);
  if (!invoice || !invoice.isPosted || invoice.status !== 'posted') {
    throw new Error('يمكن عكس فواتير المشتريات المرحّلة فقط.');
  }

  const tenantOrgId = invoice.orgId || getActiveOrgId();
  const branchId = invoice.branchId || getActiveBranchId();
  const layers = await repo.listByOrg<InventoryCostLayer>('inventory_cost_layers', tenantOrgId, [
    { field: 'sourceId', op: '==', value: invoice.id },
  ]);
  const consumed = layers.find(
    (l) => !l.deletedAt && l.remainingBaseQty < l.originalBaseQty - 0.0001
  );
  if (consumed) {
    throw new Error(
      `لا يمكن عكس فاتورة الشراء #${invoice.invoiceNo} لأن جزءاً من كمية الصنف "${consumed.itemName}" تم صرفه/بيعه بالفعل. استخدم مرتجع مشتريات أو عكس البيع أولاً.`
    );
  }

  const uow = repo.createUnitOfWork();
  if (invoice.journalEntryId) {
    const origJe = await repo.getById<Record<string, unknown>>('journal_entries', invoice.journalEntryId);
    if (origJe && Array.isArray(origJe.lines)) {
      const revId = generateId('je');
      const revLines = origJe.lines.map((l: Record<string, unknown>) => ({
        ...l,
        id: generateId('jl'),
        debit: Number(l.credit) || 0,
        credit: Number(l.debit) || 0,
        description: `عكس: ${String(l.description || '')}`,
      }));
      uow.set(
        'journal_entries',
        revId,
        stripUndefined({
          id: revId,
          orgId: tenantOrgId,
          branchId: branchId || undefined,
          entryNo: `${generateUniqueDocCode('REV')}-${String(origJe.entryNo || invoice.invoiceNo)}`,
          date: new Date().toISOString().slice(0, 10),
          type: 'adjustment',
          currencyCode: String(origJe.currencyCode || invoice.currencyCode),
          exchangeRate: Number(origJe.exchangeRate || invoice.exchangeRate || 1),
          reference: invoice.invoiceNo,
          sourceType: 'purchase_invoice',
          sourceId: invoice.id,
          description: `عكس فاتورة مشتريات #${invoice.invoiceNo}`,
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

  if (!invoice.goodsReceiptId) {
    for (const l of layers) {
      if (!l.deletedAt) {
        uow.update('inventory_cost_layers', l.id, {
          remainingBaseQty: 0,
          totalValueRemaining: 0,
          status: 'reversed',
          updatedAt: repo.serverNow(),
        });
      }
    }
    for (const line of invoice.lines) {
      const movId = generateId('mov');
      const baseCost =
        line.effectiveUnitCost && line.effectiveUnitCost > 0
          ? line.effectiveUnitCost
          : line.baseQty > 0
            ? roundDecimal((line.lineTotal + (line.allocatedExtraCost || 0)) / line.baseQty, 4)
            : 0;
      const mov: InventoryMovement = {
        id: movId,
        movementNo: `REV-PI-${invoice.invoiceNo}-${line.id.slice(-4)}`,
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
        qtyIn: 0,
        qtyOut: line.qty,
        baseQtyIn: 0,
        baseQtyOut: line.baseQty,
        unitCost: roundDecimal(baseCost * (line.conversionFactor || 1), 4),
        cogsAmount: roundMoney(line.baseQty * baseCost),
        qualityStatus: 'available',
        farmerId: invoice.supplierId,
        farmerName: invoice.supplierName,
        sourceType: 'purchase_invoice',
        sourceId: invoice.id,
        sourceRef: invoice.invoiceNo,
        notes: `عكس توريد فاتورة شراء #${invoice.invoiceNo}`,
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

  uow.update('purchase_invoices', invoice.id, {
    status: 'reversed',
    isPosted: false,
    updatedAt: repo.serverNow(),
  });

  try {
    await uow.commit();
    await recordAuditLog({
      action: 'REVERSE_PURCHASE_INVOICE',
      entityType: 'purchase_invoices',
      entityId: invoice.id,
      summary: `عكس فاتورة المشتريات #${invoice.invoiceNo}`,
      reason,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `purchase_invoices/${invoice.id}`);
  }
}

export async function savePurchaseReturn(ret: PurchaseReturn, isNew: boolean) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    const existing =
      (await repo.getById<Record<string, unknown>>('purchase_returns', ret.id)) || {};
    if (existing.orgId && existing.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: مرتجع المشتريات لا ينتمي للشركة النشطة.');
    }
    if (existing.status === 'posted' || existing.status === 'reversed') {
      throw new Error('لا يمكن تعديل مرتجع مشتريات مرحّل.');
    }
    const [supplier, wh] = await Promise.all([
      assertForeignKey('farmers', ret.supplierId, tenantOrgId, 'المورد'),
      assertForeignKey('warehouses', ret.warehouseId, tenantOrgId, 'المستودع') as Promise<
        Record<string, unknown>
      >,
    ]);
    await assertUniqueField(
      'purchase_returns',
      tenantOrgId,
      'returnNo',
      ret.returnNo,
      ret.id,
      'رقم مرتجع المشتريات'
    );
    const warehouse = wh as unknown as Warehouse;
    const cleanLines = await normalizePurchaseLines(tenantOrgId, ret.lines || [], warehouse);
    const computed = calculatePurchaseInvoiceTotals({ lines: cleanLines });

    await repo.upsert(
      'purchase_returns',
      ret.id,
      stripUndefined({
        ...ret,
        supplierName: String(supplier.name || ret.supplierName),
        warehouseName: warehouse.name || ret.warehouseName,
        exchangeRate: assertPositiveDecimal(ret.exchangeRate || 1, 'سعر الصرف', 4),
        lines: computed.lines,
        subtotal: computed.subtotal,
        taxTotal: computed.taxTotal,
        netTotal: computed.netTotal,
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
      action: isNew ? 'CREATE_PURCHASE_RETURN' : 'UPDATE_PURCHASE_RETURN',
      entityType: 'purchase_returns',
      entityId: ret.id,
      summary: `${isNew ? 'إنشاء' : 'تحديث'} مرتجع مشتريات ${ret.returnNo} - ${String(supplier.name)}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `purchase_returns/${ret.id}`);
  }
}

export async function postPurchaseReturn(retOrId: PurchaseReturn | string) {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  const id = typeof retOrId === 'string' ? retOrId : retOrId.id;
  const fresh = await repo.getById<PurchaseReturn>('purchase_returns', id);
  const ret = fresh || (typeof retOrId === 'string' ? null : retOrId);
  if (!ret) throw new Error('مرتجع المشتريات غير موجود.');
  if (ret.isPosted || ret.status === 'posted') {
    throw new Error('مرتجع المشتريات مرحّل مسبقاً.');
  }
  if (!ret.lines || ret.lines.length === 0) {
    throw new Error('لا يحتوي مرتجع المشتريات على أي أصناف.');
  }

  const tenantOrgId = ret.orgId || getActiveOrgId();
  const branchId = ret.branchId || getActiveBranchId();
  const [settings, warehouses, items, movements, reservations, costLayers] = await Promise.all([
    getCompanySettingsForOrg(tenantOrgId),
    repo.listByOrg<Warehouse>('warehouses', tenantOrgId),
    repo.listByOrg<ProduceItem>('produce_items', tenantOrgId),
    repo.listByOrg<InventoryMovement>('inventory_movements', tenantOrgId),
    repo.listByOrg<StockReservation>('stock_reservations', tenantOrgId),
    repo.listByOrg<InventoryCostLayer>('inventory_cost_layers', tenantOrgId),
  ]);
  if (ret.settlementMode === 'cash_refund') {
    await assertCashboxOrCollectorForeignKey(
      ret.cashboxId,
      tenantOrgId,
      settings.showCollectorsInCashboxes,
      'الصندوق'
    );
  }
  const positions = computeWarehouseStockPositions({
    movements,
    reservations,
    warehouses,
    produceItems: items,
    costLayers,
  });
  const itemMap = new Map(items.filter((i) => !i.deletedAt).map((i) => [i.id, i]));
  const workingLayers = costLayers.map((l) => ({ ...l }));
  const accounts = await resolveCommercialAccountMap(tenantOrgId, settings, ret.cashboxId);
  const uow = repo.createUnitOfWork();

  for (const line of ret.lines) {
    const prod = itemMap.get(line.productId);
    const matching = positions.filter(
      (p) =>
        p.ownership === 'agency_owned' &&
        p.warehouseId === (line.warehouseId || ret.warehouseId) &&
        p.productId === line.productId &&
        (!line.batchNo || !p.batchNo || p.batchNo === line.batchNo)
    );
    const availableBase = matching.reduce((s, p) => s + p.availableToSellQty, 0);
    const physicalBase = matching.reduce((s, p) => s + p.physicalAvailableQty, 0);
    const currentVal = matching.reduce((s, p) => s + p.totalStockValue, 0);
    if (!settings.allowNegativeCommercialStock && availableBase + 0.0001 < line.baseQty) {
      throw new Error(
        `الرصيد المتاح للصنف "${line.itemName}" (${availableBase} ${line.baseUnit}) غير كافٍ لتسجيل مرتجع المشتريات (${line.baseQty} ${line.baseUnit}).`
      );
    }

    const bucketLayers = workingLayers.filter(
      (l) =>
        !l.deletedAt &&
        l.status === 'active' &&
        l.remainingBaseQty > 0 &&
        l.warehouseId === (line.warehouseId || ret.warehouseId) &&
        l.productId === line.productId &&
        (!line.batchNo || !l.batchNo || l.batchNo === line.batchNo)
    );
    const fallbackCost = line.baseQty > 0 ? roundDecimal(line.lineTotal / line.baseQty, 4) : 0;
    const method = prod?.valuationMethod || settings.defaultInventoryValuationMethod || 'moving_avg';
    const consumption = consumeCommercialStockCost({
      valuationMethod: method,
      currentPhysicalQty: physicalBase,
      currentStockValue: currentVal,
      costLayers: bucketLayers,
      consumeBaseQty: line.baseQty,
      fallbackUnitCost: fallbackCost,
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

    const movId = generateId('mov');
    const mov: InventoryMovement = {
      id: movId,
      movementNo: `PR-${ret.returnNo}-${line.id.slice(-4)}`,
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
      qtyIn: 0,
      qtyOut: line.qty,
      baseQtyIn: 0,
      baseQtyOut: line.baseQty,
      unitCost: roundDecimal(
        line.qty > 0 ? line.lineTotal / line.qty : consumption.avgUnitCost * (line.conversionFactor || 1),
        4
      ),
      cogsAmount: roundMoney(line.lineTotal),
      qualityStatus: 'available',
      farmerId: ret.supplierId,
      farmerName: ret.supplierName,
      sourceType: 'purchase_return',
      sourceId: ret.id,
      sourceRef: ret.returnNo,
      notes: `صرف مرتجع مشتريات #${ret.returnNo} إلى ${ret.supplierName}`,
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
  const je = computePurchaseReturnPostingEntry({ ret, accounts, createdBy: actor.uid });
  if (je) {
    const bal = calculateJournalBalance(je.lines, je.exchangeRate);
    if (!bal.isBalanced) {
      throw new Error(`قيد مرتجع المشتريات غير متوازن (الفرق: ${bal.diff}).`);
    }
    journalEntryId = je.id;
    uow.set(
      'journal_entries',
      je.id,
      stripUndefined({ ...je, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
    );
  }

  uow.update('purchase_returns', ret.id, {
    status: 'posted',
    isPosted: true,
    journalEntryId,
    updatedAt: repo.serverNow(),
  });

  try {
    await uow.commit();
    await recordAuditLog({
      action: 'POST_PURCHASE_RETURN',
      entityType: 'purchase_returns',
      entityId: ret.id,
      summary: `ترحيل مرتجع المشتريات #${ret.returnNo} بقيمة ${ret.netTotal}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `purchase_returns/${ret.id}`);
  }
}

export async function saveSupplierNote(note: SupplierNote, isNew: boolean) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    const existing =
      (await repo.getById<Record<string, unknown>>('supplier_notes', note.id)) || {};
    if (existing.orgId && existing.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: إشعار المورد لا ينتمي للشركة النشطة.');
    }
    if (existing.status === 'posted' || existing.status === 'reversed') {
      throw new Error('لا يمكن تعديل إشعار مورد مرحّل.');
    }
    const supplier = await assertForeignKey('farmers', note.supplierId, tenantOrgId, 'المورد');
    await assertUniqueField(
      'supplier_notes',
      tenantOrgId,
      'noteNo',
      note.noteNo,
      note.id,
      'رقم إشعار المورد'
    );

    await repo.upsert(
      'supplier_notes',
      note.id,
      stripUndefined({
        ...note,
        supplierName: String(supplier.name || note.supplierName),
        amount: assertPositiveDecimal(note.amount, 'مبلغ الإشعار', 2),
        exchangeRate: assertPositiveDecimal(note.exchangeRate || 1, 'سعر الصرف', 4),
        isPosted: false,
        status: 'draft',
        orgId: tenantOrgId,
        branchId:
          (existing.branchId as string | undefined) || note.branchId || branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: (existing.createdBy as string | undefined) || actor.uid,
        createdAt: existing.createdAt || repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: isNew ? 'CREATE_SUPPLIER_NOTE' : 'UPDATE_SUPPLIER_NOTE',
      entityType: 'supplier_notes',
      entityId: note.id,
      summary: `${isNew ? 'إنشاء' : 'تحديث'} إشعار مورد (${note.noteType}) #${note.noteNo}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `supplier_notes/${note.id}`);
  }
}

export async function postSupplierNote(noteOrId: SupplierNote | string) {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  const id = typeof noteOrId === 'string' ? noteOrId : noteOrId.id;
  const fresh = await repo.getById<SupplierNote>('supplier_notes', id);
  const note = fresh || (typeof noteOrId === 'string' ? null : noteOrId);
  if (!note) throw new Error('إشعار المورد غير موجود.');
  if (note.isPosted || note.status === 'posted') {
    throw new Error('إشعار المورد مرحّل مسبقاً.');
  }

  const tenantOrgId = note.orgId || getActiveOrgId();
  const settings = await getCompanySettingsForOrg(tenantOrgId);
  const accounts = await resolveCommercialAccountMap(tenantOrgId, settings);
  let counterAccount = accounts.varianceAcc;
  if (note.accountId) {
    const acc = await repo.getById<{ id: string; code: string; name: string; deletedAt?: string | null; isGroup?: boolean }>(
      'chart_accounts',
      note.accountId
    );
    if (acc && !acc.deletedAt && acc.isGroup !== true) {
      counterAccount = { id: acc.id, code: acc.code, name: acc.name };
    }
  }

  const je = computeSupplierNotePostingEntry({
    note,
    accounts,
    counterAccount,
    createdBy: actor.uid,
  });
  if (!je) throw new Error('مبلغ إشعار المورد يجب أن يكون أكبر من صفر.');
  const bal = calculateJournalBalance(je.lines, je.exchangeRate);
  if (!bal.isBalanced) {
    throw new Error(`قيد إشعار المورد غير متوازن (الفرق: ${bal.diff}).`);
  }

  const uow = repo.createUnitOfWork();
  uow.set(
    'journal_entries',
    je.id,
    stripUndefined({ ...je, createdAt: repo.serverNow(), updatedAt: repo.serverNow() })
  );
  uow.update('supplier_notes', note.id, {
    status: 'posted',
    isPosted: true,
    journalEntryId: je.id,
    updatedAt: repo.serverNow(),
  });

  try {
    await uow.commit();
    await recordAuditLog({
      action: 'POST_SUPPLIER_NOTE',
      entityType: 'supplier_notes',
      entityId: note.id,
      summary: `ترحيل إشعار مورد #${note.noteNo} بقيمة ${note.amount}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `supplier_notes/${note.id}`);
  }
}
