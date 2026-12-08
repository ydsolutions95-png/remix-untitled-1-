import { OperationType } from '../../lib/firebase';
import { CollectionName, getActiveRepository } from '../../repositories';
import { getActiveOrgId, getActorInfo, recordAuditLog, rethrowServiceError } from './tenant';

export type CommercialDraftCollection =
  | 'purchase_requests'
  | 'purchase_orders'
  | 'goods_receipts'
  | 'purchase_invoices'
  | 'purchase_returns'
  | 'supplier_notes'
  | 'sales_quotations'
  | 'sales_orders'
  | 'sales_deliveries'
  | 'commercial_sales_invoices'
  | 'sales_returns'
  | 'stock_transfers'
  | 'stock_counts'
  | 'inventory_adjustments'
  | 'ownership_conversions';

interface DownstreamCheck {
  collection: CollectionName;
  field: string;
  label: string;
}

const DOWNSTREAM_REFERENCES: Partial<Record<CommercialDraftCollection, DownstreamCheck[]>> = {
  purchase_requests: [
    { collection: 'purchase_orders', field: 'purchaseRequestId', label: 'أمر شراء مرتبط' },
  ],
  purchase_orders: [
    { collection: 'goods_receipts', field: 'purchaseOrderId', label: 'إذن استلام مخزني مرتبط' },
    { collection: 'purchase_invoices', field: 'purchaseOrderId', label: 'فاتورة مشتريات مرتبطة' },
  ],
  goods_receipts: [
    { collection: 'purchase_invoices', field: 'goodsReceiptId', label: 'فاتورة مشتريات مرتبطة' },
  ],
  sales_quotations: [
    { collection: 'sales_orders', field: 'quotationId', label: 'أمر بيع مرتبط' },
  ],
  sales_orders: [
    { collection: 'sales_deliveries', field: 'salesOrderId', label: 'إذن تسليم مرتبط' },
    { collection: 'commercial_sales_invoices', field: 'salesOrderId', label: 'فاتورة مبيعات مرتبطة' },
  ],
  sales_deliveries: [
    { collection: 'commercial_sales_invoices', field: 'salesDeliveryId', label: 'فاتورة مبيعات مرتبطة' },
  ],
};

export async function softDeleteCommercialDraft(params: {
  collectionName: CommercialDraftCollection;
  docId: string;
  label: string;
  reason?: string;
}): Promise<void> {
  const { collectionName, docId, label, reason = 'حذف آمن لمستند مسودة غير مرحل' } = params;
  const actor = getActorInfo();
  const repo = getActiveRepository();
  const tenantOrgId = getActiveOrgId();

  const fresh = await repo.getById<Record<string, unknown>>(collectionName, docId);
  if (!fresh) {
    throw new Error(`المستند "${label}" غير موجود.`);
  }
  if (fresh.orgId !== tenantOrgId) {
    throw new Error('انتهاك عزل الشركات: المستند لا ينتمي للشركة النشطة.');
  }
  if (fresh.deletedAt) {
    throw new Error(`المستند "${label}" محذوف مسبقاً.`);
  }
  if (fresh.isPosted === true) {
    throw new Error(`لا يمكن حذف "${label}" لأنه مرحّل محاسبياً ومخزنياً. استخدم العكس أو المرتجع.`);
  }
  const status = String(fresh.status || 'draft');
  if (status !== 'draft') {
    throw new Error(
      `الحذف الآمن متاح فقط للمستندات التي ما زالت حالتها "مسودة" (الحالة الحالية: ${status}).`
    );
  }

  const checks = DOWNSTREAM_REFERENCES[collectionName] || [];
  for (const chk of checks) {
    const linked = await repo.listByOrg<Record<string, unknown>>(chk.collection, tenantOrgId, [
      { field: chk.field, op: '==', value: docId },
    ]);
    if (linked.some((d) => !d.deletedAt)) {
      throw new Error(`لا يمكن حذف "${label}" لوجود ${chk.label} غير محذوف مرتبط به.`);
    }
  }

  try {
    await repo.softDelete(collectionName, docId, actor.uid, reason);
    await recordAuditLog({
      action: 'SAFE_DELETE_DRAFT',
      entityType: collectionName,
      entityId: docId,
      summary: `حذف آمن لمسودة عملية تجارية: ${label}`,
      reason,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.DELETE, `${collectionName}/${docId}`);
  }
}
