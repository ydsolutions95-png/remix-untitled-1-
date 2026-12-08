export type CollectionName =
  | 'companies'
  | 'branches'
  | 'schema_migrations'
  | 'currencies'
  | 'exchange_rate_logs'
  | 'measure_units'
  | 'produce_items'
  | 'supplier_groups'
  | 'customer_groups'
  | 'account_groups'
  | 'chart_accounts'
  | 'cashboxes'
  | 'farmers'
  | 'customers'
  | 'brokers'
  | 'consignments'
  | 'inventory_movements'
  | 'invoices'
  | 'loans'
  | 'settlements'
  | 'vouchers'
  | 'cashbox_closures'
  | 'journal_entries'
  | 'audit_logs'
  | 'users'
  | 'warehouses'
  | 'warehouse_locations'
  | 'product_unit_conversions'
  | 'inventory_cost_layers'
  | 'stock_reservations'
  | 'stock_transfers'
  | 'stock_counts'
  | 'inventory_adjustments'
  | 'ownership_conversions'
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
  | 'document_sequences'
  | 'recurring_templates';

export interface RepositoryFilter {
  field: string;
  op: '==' | 'in' | 'array-contains';
  value: unknown;
}

export interface TenantDocument {
  id: string;
  orgId: string;
  branchId?: string;
  schemaVersion?: number;
  createdBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  deletedAt?: string | null;
  deletedBy?: string | null;
  deletionReason?: string | null;
  [key: string]: unknown;
}

export interface UnitOfWork {
  set(
    collectionName: CollectionName,
    id: string,
    data: Record<string, unknown>,
    options?: { merge?: boolean }
  ): void;
  update(collectionName: CollectionName, id: string, patch: Record<string, unknown>): void;
  delete(collectionName: CollectionName, id: string): void;
  commit(): Promise<void>;
}

export interface ErpDataRepository {
  readonly engine: 'firestore' | 'memory' | 'prisma' | 'api';
  serverNow(): unknown;
  clearFieldValue(): unknown;
  getById<T = TenantDocument>(collectionName: CollectionName, id: string): Promise<T | null>;
  listByOrg<T = TenantDocument>(
    collectionName: CollectionName,
    orgId: string,
    extraFilters?: RepositoryFilter[]
  ): Promise<T[]>;
  findUniqueConflict(
    collectionName: CollectionName,
    orgId: string,
    fieldName: string,
    value: string,
    excludeId?: string
  ): Promise<TenantDocument | null>;
  upsert(
    collectionName: CollectionName,
    id: string,
    data: Record<string, unknown>,
    options?: { merge?: boolean }
  ): Promise<void>;
  updateFields(collectionName: CollectionName, id: string, patch: Record<string, unknown>): Promise<void>;
  softDelete(collectionName: CollectionName, id: string, actorUid: string, reason: string): Promise<void>;
  restoreDeleted(collectionName: CollectionName, id: string): Promise<void>;
  hardDelete(collectionName: CollectionName, id: string): Promise<void>;
  createUnitOfWork(): UnitOfWork;
  runTransaction<R>(fn: (uow: UnitOfWork) => Promise<R> | R): Promise<R>;
  subscribeByOrg<T = TenantDocument>(
    collectionName: CollectionName,
    orgId: string,
    onData: (rows: T[]) => void,
    onError?: (err: unknown) => void
  ): () => void;
  subscribeFiltered<T = TenantDocument>(
    collectionName: CollectionName,
    filters: RepositoryFilter[],
    onData: (rows: T[]) => void,
    onError?: (err: unknown) => void,
    idField?: string
  ): () => void;
}
