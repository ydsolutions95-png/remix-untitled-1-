import { CollectionName, ErpDataRepository, TenantDocument } from './types';

export const TENANT_MIGRATION_COLLECTIONS: readonly CollectionName[] = [
  'companies',
  'branches',
  'schema_migrations',
  'currencies',
  'exchange_rate_logs',
  'measure_units',
  'produce_items',
  'supplier_groups',
  'customer_groups',
  'account_groups',
  'chart_accounts',
  'cashboxes',
  'farmers',
  'customers',
  'brokers',
  'consignments',
  'inventory_movements',
  'invoices',
  'loans',
  'settlements',
  'vouchers',
  'cashbox_closures',
  'journal_entries',
  'warehouses',
  'warehouse_locations',
  'product_unit_conversions',
  'inventory_cost_layers',
  'stock_reservations',
  'stock_transfers',
  'stock_counts',
  'inventory_adjustments',
  'ownership_conversions',
  'purchase_requests',
  'purchase_orders',
  'goods_receipts',
  'purchase_invoices',
  'purchase_returns',
  'supplier_notes',
  'sales_quotations',
  'sales_orders',
  'sales_deliveries',
  'commercial_sales_invoices',
  'sales_returns',
  'document_sequences',
  'audit_logs',
] as const;

export interface CollectionParityResult {
  collection: CollectionName;
  sourceCount: number;
  targetCount: number;
  missingInTarget: string[];
  extraInTarget: string[];
  fieldMismatches: string[];
  isMatched: boolean;
}

export interface TenantParityReport {
  orgId: string;
  checkedAt: string;
  isFullyMatched: boolean;
  totalSourceRecords: number;
  totalTargetRecords: number;
  collections: CollectionParityResult[];
}

function stableComparablePayload(doc: Record<string, unknown>): string {
  const ignoredKeys = new Set(['createdAt', 'updatedAt']);
  const normalize = (val: unknown): unknown => {
    if (Array.isArray(val)) return val.map(normalize);
    if (val && typeof val === 'object') {
      const obj = val as Record<string, unknown>;
      // Normalize Firestore Timestamp-like objects cleanly
      if (typeof obj.toDate === 'function') {
        return (obj.toDate as () => Date)().toISOString();
      }
      const sorted: Record<string, unknown> = {};
      for (const k of Object.keys(obj).sort()) {
        if (!ignoredKeys.has(k) && obj[k] !== undefined) {
          sorted[k] = normalize(obj[k]);
        }
      }
      return sorted;
    }
    return val;
  };
  return JSON.stringify(normalize(doc));
}

export async function verifyTenantDataParity(
  sourceRepo: ErpDataRepository,
  targetRepo: ErpDataRepository,
  orgId: string,
  collections: readonly CollectionName[] = TENANT_MIGRATION_COLLECTIONS
): Promise<TenantParityReport> {
  const results: CollectionParityResult[] = [];
  let totalSourceRecords = 0;
  let totalTargetRecords = 0;

  for (const collection of collections) {
    const [srcRows, tgtRows] = await Promise.all([
      sourceRepo.listByOrg<TenantDocument>(collection, orgId),
      targetRepo.listByOrg<TenantDocument>(collection, orgId),
    ]);

    totalSourceRecords += srcRows.length;
    totalTargetRecords += tgtRows.length;

    const srcMap = new Map(srcRows.map((r) => [r.id, r]));
    const tgtMap = new Map(tgtRows.map((r) => [r.id, r]));

    const missingInTarget: string[] = [];
    const fieldMismatches: string[] = [];
    const extraInTarget: string[] = [];

    for (const [id, srcDoc] of srcMap.entries()) {
      const tgtDoc = tgtMap.get(id);
      if (!tgtDoc) {
        missingInTarget.push(id);
        continue;
      }
      if (stableComparablePayload(srcDoc) !== stableComparablePayload(tgtDoc)) {
        fieldMismatches.push(id);
      }
    }

    for (const id of tgtMap.keys()) {
      if (!srcMap.has(id)) {
        extraInTarget.push(id);
      }
    }

    const isMatched =
      missingInTarget.length === 0 && extraInTarget.length === 0 && fieldMismatches.length === 0;

    results.push({
      collection,
      sourceCount: srcRows.length,
      targetCount: tgtRows.length,
      missingInTarget,
      extraInTarget,
      fieldMismatches,
      isMatched,
    });
  }

  return {
    orgId,
    checkedAt: new Date().toISOString(),
    isFullyMatched: results.every((r) => r.isMatched),
    totalSourceRecords,
    totalTargetRecords,
    collections: results,
  };
}

export async function syncTenantToRepository(
  sourceRepo: ErpDataRepository,
  targetRepo: ErpDataRepository,
  orgId: string,
  collections: readonly CollectionName[] = TENANT_MIGRATION_COLLECTIONS
): Promise<{ copiedRecords: number; parity: TenantParityReport }> {
  let copiedRecords = 0;

  for (const collection of collections) {
    const rows = await sourceRepo.listByOrg<TenantDocument>(collection, orgId);
    if (rows.length === 0) continue;

    await targetRepo.runTransaction(async (uow) => {
      for (const row of rows) {
        uow.set(collection, row.id, row);
        copiedRecords++;
      }
    });
  }

  const parity = await verifyTenantDataParity(sourceRepo, targetRepo, orgId, collections);
  return { copiedRecords, parity };
}
