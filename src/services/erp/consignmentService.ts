import { OperationType } from '../../lib/firebase';
import { getActiveRepository } from '../../repositories';
import { ConsignmentReceipt, InventoryMovement } from '../../types/accounting';
import { generateId } from '../../utils/format';
import {
  assertForeignKey,
  assertNonNegativeDecimal,
  assertPositiveDecimal,
  assertUniqueField,
  CURRENT_SCHEMA_VERSION,
  getActiveBranchId,
  getActiveOrgId,
  getActorInfo,
  recordAuditLog,
  rethrowServiceError,
  stripUndefined,
} from './tenant';

export async function saveConsignment(c: ConsignmentReceipt, isNew: boolean) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    const existing = (await repo.getById<Record<string, unknown>>('consignments', c.id)) || {};
    if (existing.orgId && existing.orgId !== tenantOrgId) {
      throw new Error('انتهاك عزل الشركات: سند الأمانة لا ينتمي للشركة النشطة.');
    }
    await assertUniqueField('consignments', tenantOrgId, 'receiptNo', c.receiptNo, c.id, 'رقم سند الاستلام');
    if (c.farmerId) {
      await assertForeignKey('farmers', c.farmerId, tenantOrgId, 'المزارع');
    }

    const packageCount = assertPositiveDecimal(c.packageCount, 'عدد العبوات', 3);
    const grossWeight = assertNonNegativeDecimal(c.grossWeight, 'الوزن القائم', 3);
    const netWeight = assertNonNegativeDecimal(c.netWeight, 'الوزن الصافي', 3);

    await repo.upsert(
      'consignments',
      c.id,
      stripUndefined({
        ...c,
        packageCount,
        grossWeight,
        netWeight,
        orgId: tenantOrgId,
        branchId: (existing.branchId as string | undefined) || c.branchId || branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: (existing.createdBy as string | undefined) || actor.uid,
        createdAt: existing.createdAt || repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: isNew ? 'CREATE_CONSIGNMENT' : 'UPDATE_CONSIGNMENT',
      entityType: 'consignments',
      entityId: c.id,
      summary: `${isNew ? 'تسجيل' : 'تعديل'} سند استلام أمانة ${c.receiptNo} (${c.farmerName})`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `consignments/${c.id}`);
  }
}

export async function postConsignmentReceipt(c: ConsignmentReceipt) {
  const actor = getActorInfo();
  const tenantOrgId = c.orgId || getActiveOrgId();
  const branchId = c.branchId || getActiveBranchId();
  if (c.isPosted || c.status === 'posted') throw new Error('سند الاستلام مرحّل مسبقاً.');
  await assertForeignKey('farmers', c.farmerId, tenantOrgId, 'المزارع');

  const repo = getActiveRepository();
  const uow = repo.createUnitOfWork();
  const movId = generateId('mov');
  const mov: InventoryMovement = {
    id: movId,
    movementNo: `IN-${c.receiptNo}`,
    date: c.date,
    type: 'receive',
    ownership: 'consignment',
    warehouse: c.warehouse,
    batchNo: c.batchNo,
    item: c.item,
    unit: c.unit,
    qtyIn: assertPositiveDecimal(c.packageCount, 'عدد العبوات', 3),
    qtyOut: 0,
    unitCost: 0,
    farmerId: c.farmerId,
    farmerName: c.farmerName,
    sourceType: 'consignment',
    sourceId: c.id,
    sourceRef: c.receiptNo,
    notes: `اعتماد وترحيل استلام أمانة ${c.receiptNo}`,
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
  uow.update('consignments', c.id, {
    isPosted: true,
    status: 'posted',
    updatedAt: repo.serverNow(),
  });
  try {
    await uow.commit();
    await recordAuditLog({
      action: 'POST_CONSIGNMENT',
      entityType: 'consignments',
      entityId: c.id,
      summary: `اعتماد وترحيل سند استلام الأمانة ${c.receiptNo} وإضافة ${c.packageCount} ${c.unit} للمخزون`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `consignments/${c.id}`);
  }
}

export async function updateConsignmentStatus(
  c: ConsignmentReceipt,
  nextStatus: 'draft' | 'approved' | 'cancelled',
  reason?: string
) {
  if (c.isPosted || c.status === 'posted') {
    throw new Error('لا يمكن رفض أو إلغاء سند أمانة مرحّل للمخزون.');
  }
  const tenantOrgId = c.orgId || getActiveOrgId();
  const repo = getActiveRepository();
  try {
    await repo.updateFields('consignments', c.id, {
      status: nextStatus,
      updatedAt: repo.serverNow(),
    });
    const label = nextStatus === 'approved' ? 'اعتماد' : nextStatus === 'cancelled' ? 'رفض/إلغاء' : 'إرجاع للمسودة';
    await recordAuditLog({
      action: `CONSIGNMENT_${nextStatus.toUpperCase()}`,
      entityType: 'consignments',
      entityId: c.id,
      summary: `${label} سند استلام الأمانة ${c.receiptNo}`,
      reason,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.UPDATE, `consignments/${c.id}`);
  }
}

export async function saveInventoryMovement(mov: InventoryMovement) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  try {
    if (mov.movementNo && mov.movementNo.trim()) {
      await assertUniqueField('inventory_movements', tenantOrgId, 'movementNo', mov.movementNo, mov.id, 'رقم الحركة المخزنية');
    }
    if (mov.farmerId && mov.farmerId.trim()) {
      await assertForeignKey('farmers', mov.farmerId, tenantOrgId, 'المزارع');
    }
    const qtyIn = assertNonNegativeDecimal(mov.qtyIn, 'الكمية الواردة', 3);
    const qtyOut = assertNonNegativeDecimal(mov.qtyOut, 'الكمية الصادرة', 3);
    if (qtyIn + qtyOut <= 0) {
      throw new Error('قيد التحقق (CHECK): يجب أن تكون الكمية الواردة أو الصادرة أكبر من صفر.');
    }
    await repo.upsert(
      'inventory_movements',
      mov.id,
      stripUndefined({
        ...mov,
        qtyIn,
        qtyOut,
        unitCost: assertNonNegativeDecimal(mov.unitCost, 'تكلفة الوحدة', 2),
        orgId: tenantOrgId,
        branchId: mov.branchId || branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: actor.uid,
        createdAt: repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
    await recordAuditLog({
      action: 'INVENTORY_MOVEMENT',
      entityType: 'inventory_movements',
      entityId: mov.id,
      summary: `حركة مخزون (${mov.type}) للصنف ${mov.item} - مستودع ${mov.warehouse}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.CREATE, `inventory_movements/${mov.id}`);
  }
}
