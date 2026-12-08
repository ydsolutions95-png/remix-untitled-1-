import { buildSeedData, ORG_ID } from '../../data/seedData';
import { OperationType } from '../../lib/firebase';
import { CollectionName, getActiveRepository } from '../../repositories';
import { Currency } from '../../types/accounting';
import {
  generateUuid,
  isValidInternationalPhone,
  normalizeInternationalPhone,
  roundMoney,
} from '../../utils/format';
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
import { ensureCommercialDefaultsInitialized } from './companyService';

export async function seedDemoData(options?: {
  restoreSoftDeleted?: boolean;
}): Promise<{ createdCount: number; restoredCount: number }> {
  const actor = getActorInfo();
  const restoreSoftDeleted = Boolean(options?.restoreSoftDeleted);
  const seed = buildSeedData(actor.uid);
  const repo = getActiveRepository();

  const collectionsToSeed: [CollectionName, Record<string, unknown>[]][] = [
    ['currencies', seed.currencies as unknown as Record<string, unknown>[]],
    ['measure_units', seed.measureUnits as unknown as Record<string, unknown>[]],
    ['warehouses', seed.warehouses as unknown as Record<string, unknown>[]],
    ['warehouse_locations', seed.warehouseLocations as unknown as Record<string, unknown>[]],
    ['produce_items', seed.produceItems as unknown as Record<string, unknown>[]],
    ['product_unit_conversions', seed.productUnitConversions as unknown as Record<string, unknown>[]],
    ['supplier_groups', seed.supplierGroups as unknown as Record<string, unknown>[]],
    ['customer_groups', seed.customerGroups as unknown as Record<string, unknown>[]],
    ['account_groups', seed.accountGroups as unknown as Record<string, unknown>[]],
    ['chart_accounts', seed.chartAccounts as unknown as Record<string, unknown>[]],
    ['cashboxes', seed.cashboxes as unknown as Record<string, unknown>[]],
    ['brokers', seed.brokers as unknown as Record<string, unknown>[]],
    ['farmers', seed.farmers as unknown as Record<string, unknown>[]],
    ['customers', seed.customers as unknown as Record<string, unknown>[]],
    ['consignments', seed.consignments as unknown as Record<string, unknown>[]],
    ['inventory_cost_layers', seed.inventoryCostLayers as unknown as Record<string, unknown>[]],
    ['inventory_movements', seed.inventoryMovements as unknown as Record<string, unknown>[]],
    ['invoices', seed.invoices as unknown as Record<string, unknown>[]],
    ['vouchers', seed.vouchers as unknown as Record<string, unknown>[]],
    ['loans', seed.loans as unknown as Record<string, unknown>[]],
    ['journal_entries', seed.journalEntries as unknown as Record<string, unknown>[]],
  ];

  let createdCount = 0;
  let restoredCount = 0;
  let uow = repo.createUnitOfWork();
  let opCount = 0;

  try {
    const existingLists = await Promise.all(
      collectionsToSeed.map(([colName]) => repo.listByOrg<Record<string, unknown>>(colName, ORG_ID))
    );

    for (let idx = 0; idx < collectionsToSeed.length; idx++) {
      const [colName, docsList] = collectionsToSeed[idx];
      const existingMap = new Map<string, Record<string, unknown>>();
      for (const row of existingLists[idx]) {
        existingMap.set(String(row.id), row);
      }

      for (const item of docsList) {
        const id = String(item.id);
        const existing = existingMap.get(id);
        if (!existing) {
          uow.set(
            colName,
            id,
            stripUndefined({
              ...item,
              orgId: ORG_ID,
              createdBy: actor.uid,
              createdAt: repo.serverNow(),
              updatedAt: repo.serverNow(),
            })
          );
          createdCount++;
          opCount++;
        } else if (restoreSoftDeleted && existing.deletedAt) {
          uow.update(colName, id, {
            deletedAt: null,
            deletedBy: null,
            deletionReason: null,
            updatedAt: repo.serverNow(),
          });
          restoredCount++;
          opCount++;
        }

        if (opCount >= 380) {
          await uow.commit();
          uow = repo.createUnitOfWork();
          opCount = 0;
        }
      }
    }

    if (opCount > 0) {
      await uow.commit();
    }

    if (createdCount > 0 || restoredCount > 0) {
      await recordAuditLog({
        action: 'SEED_DATABASE',
        entityType: 'system',
        entityId: ORG_ID,
        summary: `تحميل البيانات التجريبية (إضافة ${createdCount} سجل، استرجاع ${restoredCount} سجل)`,
      });
    }

    return { createdCount, restoredCount };
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, 'seed_demo_data');
  }
}

export async function ensureSeedDataInitialized() {
  const repo = getActiveRepository();
  const [currenciesList, chartList] = await Promise.all([
    repo.listByOrg('currencies', ORG_ID),
    repo.listByOrg('chart_accounts', ORG_ID),
  ]);
  if (currenciesList.length > 0 && chartList.length > 0) {
    await ensureCommercialDefaultsInitialized(ORG_ID);
    return false;
  }

  const { createdCount } = await seedDemoData({ restoreSoftDeleted: false });
  return createdCount > 0;
}

export async function saveMasterRecord<T extends { id: string; name: string }>(
  collectionName: string,
  record: T,
  isNew: boolean
) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  const colName = collectionName as CollectionName;

  try {
    const recAny = record as Record<string, unknown>;
    if (typeof recAny.code === 'string' && recAny.code.trim()) {
      await assertUniqueField(
        collectionName,
        tenantOrgId,
        'code',
        recAny.code,
        record.id,
        'الرمز'
      );
    }
    if (collectionName === 'farmers' && typeof recAny.groupId === 'string' && recAny.groupId.trim()) {
      await assertForeignKey('supplier_groups', recAny.groupId, tenantOrgId, 'مجموعة المزارع');
    }
    if (collectionName === 'customers' && typeof recAny.groupId === 'string' && recAny.groupId.trim()) {
      await assertForeignKey('customer_groups', recAny.groupId, tenantOrgId, 'مجموعة العميل');
    }
    if (collectionName === 'chart_accounts' && typeof recAny.groupId === 'string' && recAny.groupId.trim()) {
      await assertForeignKey('account_groups', recAny.groupId, tenantOrgId, 'مجموعة الحساب');
    }
    if (collectionName === 'chart_accounts' && typeof recAny.parentId === 'string' && recAny.parentId.trim()) {
      await assertForeignKey('chart_accounts', recAny.parentId, tenantOrgId, 'الحساب الأب');
    }
    if (collectionName === 'cashboxes' && typeof recAny.chartAccountId === 'string' && recAny.chartAccountId.trim()) {
      const cashAcc = await assertForeignKey('chart_accounts', recAny.chartAccountId, tenantOrgId, 'حساب الصندوق المحاسبي');
      if (cashAcc.isGroup === true) {
        throw new Error('يجب اختيار حساب فرعي غير تجميعي لربطه بالصندوق.');
      }
    }

    if (collectionName === 'warehouse_locations' && typeof recAny.warehouseId === 'string' && recAny.warehouseId.trim()) {
      const wh = await assertForeignKey('warehouses', recAny.warehouseId, tenantOrgId, 'المخزن');
      recAny.warehouseName = String(wh.name || recAny.warehouseName || '');
    }
    if (collectionName === 'product_unit_conversions' && typeof recAny.productId === 'string' && recAny.productId.trim()) {
      const item = await assertForeignKey('produce_items', recAny.productId, tenantOrgId, 'الصنف');
      recAny.productName = String(item.name || recAny.productName || '');
      recAny.baseUnitName = String(item.defaultUnit || recAny.baseUnitName || '');
    }

    const normalizedRecord: Record<string, unknown> = { ...recAny };
    if (typeof recAny.openingBalance === 'number') {
      normalizedRecord.openingBalance = roundMoney(recAny.openingBalance);
    }
    if (typeof recAny.creditLimit === 'number') {
      normalizedRecord.creditLimit = assertNonNegativeDecimal(recAny.creditLimit, 'حد الائتمان', 2);
    }
    if (typeof recAny.defaultPrice === 'number') {
      normalizedRecord.defaultPrice = assertNonNegativeDecimal(recAny.defaultPrice, 'السعر الافتراضي', 2);
    }
    if (typeof recAny.defaultPurchasePrice === 'number') {
      normalizedRecord.defaultPurchasePrice = assertNonNegativeDecimal(recAny.defaultPurchasePrice, 'سعر الشراء الافتراضي', 2);
    }
    if (typeof recAny.defaultSellingPrice === 'number') {
      normalizedRecord.defaultSellingPrice = assertNonNegativeDecimal(recAny.defaultSellingPrice, 'سعر البيع الافتراضي', 2);
    }
    if (typeof recAny.minStock === 'number') {
      normalizedRecord.minStock = assertNonNegativeDecimal(recAny.minStock, 'الحد الأدنى للمخزون', 4);
    }
    if (typeof recAny.reorderPoint === 'number') {
      normalizedRecord.reorderPoint = assertNonNegativeDecimal(recAny.reorderPoint, 'نقطة إعادة الطلب', 4);
    }
    if (typeof recAny.maxStock === 'number') {
      normalizedRecord.maxStock = assertNonNegativeDecimal(recAny.maxStock, 'الحد الأقصى للمخزون', 4);
    }
    if (typeof recAny.conversionFactor === 'number') {
      normalizedRecord.conversionFactor = assertPositiveDecimal(recAny.conversionFactor, 'معامل التحويل', 4);
    }
    if (typeof recAny.paymentTermsDays === 'number') {
      normalizedRecord.paymentTermsDays = Math.round(assertNonNegativeDecimal(recAny.paymentTermsDays, 'مدة السداد بالأيام', 0));
    }
    if (typeof recAny.commissionShare === 'number') {
      normalizedRecord.commissionShare = assertNonNegativeDecimal(recAny.commissionShare, 'نسبة الدلال', 2);
    }
    if (typeof recAny.commissionRate === 'number') {
      const rateVal = assertNonNegativeDecimal(recAny.commissionRate, 'نسبة العمولة', 2);
      if (rateVal > 100) {
        throw new Error('نسبة العمولة لا يمكن أن تتجاوز 100%.');
      }
      normalizedRecord.commissionRate = rateVal;
    } else if (recAny.commissionRate === null) {
      normalizedRecord.commissionRate = null;
    }
    if (typeof recAny.defaultCommissionRate === 'number') {
      normalizedRecord.defaultCommissionRate = assertNonNegativeDecimal(recAny.defaultCommissionRate, 'نسبة العمولة الافتراضية', 2);
    }
    if (typeof recAny.defaultCreditLimit === 'number') {
      normalizedRecord.defaultCreditLimit = assertNonNegativeDecimal(recAny.defaultCreditLimit, 'حد الائتمان الافتراضي', 2);
    }
    if (typeof recAny.defaultDiscountRate === 'number') {
      normalizedRecord.defaultDiscountRate = assertNonNegativeDecimal(recAny.defaultDiscountRate, 'نسبة الخصم الافتراضية', 2);
    }
    if (typeof recAny.conversionToBase === 'number') {
      normalizedRecord.conversionToBase = assertPositiveDecimal(recAny.conversionToBase, 'معامل التحويل الأساسي', 4);
    }
    if (typeof recAny.feeAmount === 'number') {
      normalizedRecord.feeAmount = assertNonNegativeDecimal(recAny.feeAmount, 'مبلغ الرسوم', 2);
    } else if (recAny.feeAmount === null) {
      normalizedRecord.feeAmount = null;
    }
    if ('isAlsoCustomer' in recAny) {
      normalizedRecord.isAlsoCustomer = Boolean(recAny.isAlsoCustomer);
    }
    if ('isSubjectToFees' in recAny) {
      normalizedRecord.isSubjectToFees = Boolean(recAny.isSubjectToFees);
    }
    if ('enableSms' in recAny) {
      normalizedRecord.enableSms = Boolean(recAny.enableSms);
    }
    if ('enableWhatsapp' in recAny) {
      normalizedRecord.enableWhatsapp = Boolean(recAny.enableWhatsapp);
    }
    if (collectionName === 'cashboxes' && recAny.chartAccountId === '') {
      normalizedRecord.chartAccountId = null;
    }
    if (Boolean(normalizedRecord.enableSms) || Boolean(normalizedRecord.enableWhatsapp)) {
      const normPhone = normalizeInternationalPhone(String(recAny.phone || ''));
      if (!isValidInternationalPhone(normPhone)) {
        throw new Error(
          'عند تفعيل رسائل SMS أو واتس آب يجب إدخال رقم الهاتف بالصيغة الدولية الصحيحة (مثال: +967770001122).'
        );
      }
      normalizedRecord.phone = normPhone;
    }

    if (isNew) {
      await repo.upsert(
        colName,
        record.id,
        stripUndefined({
          ...normalizedRecord,
          orgId: tenantOrgId,
          branchId: (recAny.branchId as string | undefined) || branchId || undefined,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          createdBy: actor.uid,
          createdAt: repo.serverNow(),
          updatedAt: repo.serverNow(),
        })
      );
    } else {
      const existingData = (await repo.getById<Record<string, unknown>>(colName, record.id)) || {};
      if (existingData.orgId && existingData.orgId !== tenantOrgId) {
        throw new Error('انتهاك عزل الشركات: لا يمكن تعديل سجل لا ينتمي للشركة النشطة.');
      }
      await repo.upsert(
        colName,
        record.id,
        stripUndefined({
          ...normalizedRecord,
          orgId: tenantOrgId,
          branchId:
            (existingData.branchId as string | undefined) ||
            (recAny.branchId as string | undefined) ||
            branchId ||
            undefined,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          createdBy: (existingData.createdBy as string | undefined) || actor.uid,
          createdAt: existingData.createdAt || repo.serverNow(),
          updatedAt: repo.serverNow(),
        })
      );
    }
    await recordAuditLog({
      action: isNew ? 'CREATE' : 'UPDATE',
      entityType: collectionName,
      entityId: record.id,
      summary: `${isNew ? 'إضافة' : 'تعديل'} سجل: ${record.name}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `${collectionName}/${record.id}`);
  }
}

export async function saveCurrencyWithHistory(
  currency: Currency,
  previousRate: number | null,
  allCurrencies: Currency[]
) {
  const actor = getActorInfo();
  const tenantOrgId = getActiveOrgId();
  const branchId = getActiveBranchId();
  const repo = getActiveRepository();
  const exchangeRate = assertPositiveDecimal(currency.exchangeRate, 'سعر الصرف', 4);
  await assertUniqueField('currencies', tenantOrgId, 'code', currency.code, currency.id, 'رمز العملة');

  const uow = repo.createUnitOfWork();
  const existingRow = await repo.getById<Record<string, unknown>>('currencies', currency.id);
  const existingData = existingRow || {};
  if (existingData.orgId && existingData.orgId !== tenantOrgId) {
    throw new Error('انتهاك عزل الشركات: العملة لا تنتمي للشركة النشطة.');
  }

  if (currency.isDefault) {
    for (const c of allCurrencies) {
      if (c.id !== currency.id && c.isDefault && c.orgId === tenantOrgId) {
        uow.update('currencies', c.id, {
          isDefault: false,
          updatedAt: repo.serverNow(),
        });
      }
    }
  }

  uow.set(
    'currencies',
    currency.id,
    stripUndefined({
      ...currency,
      exchangeRate,
      orgId: tenantOrgId,
      branchId: branchId || undefined,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdBy: (existingData.createdBy as string | undefined) || actor.uid,
      createdAt: existingData.createdAt || repo.serverNow(),
      updatedAt: repo.serverNow(),
    })
  );

  if (previousRate !== null && previousRate !== exchangeRate) {
    const logId = generateUuid();
    uow.set(
      'exchange_rate_logs',
      logId,
      stripUndefined({
        id: logId,
        name: `تحديث سعر صرف ${currency.code}`,
        currencyCode: currency.code,
        previousRate,
        newRate: exchangeRate,
        effectiveDate: new Date().toISOString().slice(0, 10),
        notes: `تم تعديل السعر من ${previousRate} إلى ${exchangeRate} مع حفظ الأسعار التاريخية للمستندات السابقة`,
        orgId: tenantOrgId,
        branchId: branchId || undefined,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdBy: actor.uid,
        createdAt: repo.serverNow(),
        updatedAt: repo.serverNow(),
      })
    );
  }

  try {
    await uow.commit();
    await recordAuditLog({
      action: existingRow ? 'UPDATE_CURRENCY' : 'CREATE_CURRENCY',
      entityType: 'currencies',
      entityId: currency.id,
      summary: `حفظ العملة ${currency.name} (${currency.code}) بسعر صرف ${exchangeRate}`,
      orgId: tenantOrgId,
    });
  } catch (err) {
    rethrowServiceError(err, OperationType.WRITE, `currencies/${currency.id}`);
  }
}

export async function softDeleteRecord(
  collectionName: string,
  docId: string,
  reason: string,
  label: string
) {
  const actor = getActorInfo();
  const repo = getActiveRepository();
  await repo.softDelete(collectionName as CollectionName, docId, actor.uid, reason);
  await recordAuditLog({
    action: 'SOFT_DELETE',
    entityType: collectionName,
    entityId: docId,
    summary: `نقل إلى سلة المحذوفات: ${label}`,
    reason,
  });
}

export async function restoreDeletedRecord(collectionName: string, docId: string, label: string) {
  await getActiveRepository().restoreDeleted(collectionName as CollectionName, docId);
  await recordAuditLog({
    action: 'RESTORE',
    entityType: collectionName,
    entityId: docId,
    summary: `استرجاع من سلة المحذوفات: ${label}`,
  });
}

export async function hardDeleteRecord(collectionName: string, docId: string, label: string) {
  const repo = getActiveRepository();
  const data = await repo.getById<Record<string, unknown>>(collectionName as CollectionName, docId);
  if (data) {
    if (data.status === 'posted' || data.status === 'reversed' || data.isSystem === true) {
      throw new Error('لا يمكن الحذف النهائي لمستند مرحّل أو معكوس أو حساب نظامي. استخدم العكس المحاسبي.');
    }
  }
  await repo.hardDelete(collectionName as CollectionName, docId);
  await recordAuditLog({
    action: 'HARD_DELETE',
    entityType: collectionName,
    entityId: docId,
    summary: `حذف نهائي: ${label}`,
  });
}
