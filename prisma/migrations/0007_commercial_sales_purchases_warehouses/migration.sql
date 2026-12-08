-- Migration 0007: Unified Commercial Sales, Purchasing & Multi-Warehouse Inventory Management (Additive)

-- 1. Additive columns on existing tables
ALTER TABLE "companies"
  ADD COLUMN IF NOT EXISTS "defaultInventoryValuationMethod" TEXT NOT NULL DEFAULT 'moving_avg',
  ADD COLUMN IF NOT EXISTS "allowNegativeCommercialStock" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "autoReserveOnSalesOrder" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "requireGrnBeforePurchaseInvoice" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "defaultCommercialInventoryAccountId" TEXT NOT NULL DEFAULT 'acc_1106',
  ADD COLUMN IF NOT EXISTS "defaultCommercialApAccountId" TEXT NOT NULL DEFAULT 'acc_2103',
  ADD COLUMN IF NOT EXISTS "defaultGrniAccountId" TEXT NOT NULL DEFAULT 'acc_2104',
  ADD COLUMN IF NOT EXISTS "defaultCommercialSalesAccountId" TEXT NOT NULL DEFAULT 'acc_4103',
  ADD COLUMN IF NOT EXISTS "defaultSalesReturnAccountId" TEXT NOT NULL DEFAULT 'acc_4104',
  ADD COLUMN IF NOT EXISTS "defaultCogsAccountId" TEXT NOT NULL DEFAULT 'acc_5103',
  ADD COLUMN IF NOT EXISTS "defaultInventoryVarianceAccountId" TEXT NOT NULL DEFAULT 'acc_5104';

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "allowedBranchIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "allowedWarehouseIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "maxDiscountPercent" DECIMAL(10,4),
  ADD COLUMN IF NOT EXISTS "maxApprovalAmount" DECIMAL(18,2),
  ADD COLUMN IF NOT EXISTS "customPermissions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "produce_items"
  ADD COLUMN IF NOT EXISTS "nameEn" TEXT,
  ADD COLUMN IF NOT EXISTS "barcode" TEXT,
  ADD COLUMN IF NOT EXISTS "sku" TEXT,
  ADD COLUMN IF NOT EXISTS "productType" TEXT DEFAULT 'agricultural',
  ADD COLUMN IF NOT EXISTS "defaultPurchasePrice" DECIMAL(18,2),
  ADD COLUMN IF NOT EXISTS "defaultSellingPrice" DECIMAL(18,2),
  ADD COLUMN IF NOT EXISTS "valuationMethod" TEXT DEFAULT 'moving_avg',
  ADD COLUMN IF NOT EXISTS "minStock" DECIMAL(18,4),
  ADD COLUMN IF NOT EXISTS "reorderPoint" DECIMAL(18,4),
  ADD COLUMN IF NOT EXISTS "maxStock" DECIMAL(18,4),
  ADD COLUMN IF NOT EXISTS "trackBatches" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "trackExpiry" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "sellByWeight" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "allowFractional" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "purchaseAccountId" TEXT,
  ADD COLUMN IF NOT EXISTS "salesAccountId" TEXT,
  ADD COLUMN IF NOT EXISTS "cogsAccountId" TEXT;

ALTER TABLE "farmers"
  ADD COLUMN IF NOT EXISTS "supplierKind" TEXT DEFAULT 'farmer_consignment',
  ADD COLUMN IF NOT EXISTS "taxNo" TEXT,
  ADD COLUMN IF NOT EXISTS "address" TEXT,
  ADD COLUMN IF NOT EXISTS "paymentTermsDays" INTEGER,
  ADD COLUMN IF NOT EXISTS "contactPerson" TEXT;

ALTER TABLE "customers"
  ADD COLUMN IF NOT EXISTS "customerKind" TEXT DEFAULT 'both',
  ADD COLUMN IF NOT EXISTS "taxNo" TEXT,
  ADD COLUMN IF NOT EXISTS "address" TEXT,
  ADD COLUMN IF NOT EXISTS "paymentTermsDays" INTEGER;

ALTER TABLE "inventory_movements"
  ADD COLUMN IF NOT EXISTS "warehouseId" TEXT,
  ADD COLUMN IF NOT EXISTS "locationId" TEXT,
  ADD COLUMN IF NOT EXISTS "locationName" TEXT,
  ADD COLUMN IF NOT EXISTS "targetWarehouseId" TEXT,
  ADD COLUMN IF NOT EXISTS "targetLocationId" TEXT,
  ADD COLUMN IF NOT EXISTS "expiryDate" TEXT,
  ADD COLUMN IF NOT EXISTS "productId" TEXT,
  ADD COLUMN IF NOT EXISTS "baseUnit" TEXT,
  ADD COLUMN IF NOT EXISTS "conversionFactor" DECIMAL(18,4),
  ADD COLUMN IF NOT EXISTS "baseQtyIn" DECIMAL(18,4),
  ADD COLUMN IF NOT EXISTS "baseQtyOut" DECIMAL(18,4),
  ADD COLUMN IF NOT EXISTS "cogsAmount" DECIMAL(18,2),
  ADD COLUMN IF NOT EXISTS "qualityStatus" TEXT DEFAULT 'available',
  ADD COLUMN IF NOT EXISTS "costLayerId" TEXT,
  ADD COLUMN IF NOT EXISTS "reversedMovementId" TEXT;

CREATE INDEX IF NOT EXISTS "inventory_movements_orgId_warehouseId_productId_idx" ON "inventory_movements" ("orgId", "warehouseId", "productId");

-- 2. Warehouses & Locations
CREATE TABLE IF NOT EXISTS "warehouses" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "branchId" TEXT,
  "schemaVersion" INTEGER NOT NULL DEFAULT 2,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "warehouseType" TEXT NOT NULL DEFAULT 'main',
  "address" TEXT,
  "managerName" TEXT,
  "phone" TEXT,
  "allowConsignment" BOOLEAN NOT NULL DEFAULT true,
  "allowCommercial" BOOLEAN NOT NULL DEFAULT true,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "notes" TEXT,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TEXT,
  "deletedBy" TEXT,
  "deletionReason" TEXT,
  CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "warehouses_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "warehouses_orgId_deletedAt_idx" ON "warehouses" ("orgId", "deletedAt");
CREATE INDEX IF NOT EXISTS "warehouses_orgId_code_idx" ON "warehouses" ("orgId", "code");

CREATE TABLE IF NOT EXISTS "warehouse_locations" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "branchId" TEXT,
  "schemaVersion" INTEGER NOT NULL DEFAULT 2,
  "warehouseId" TEXT NOT NULL,
  "warehouseName" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'bin',
  "isQuarantine" BOOLEAN NOT NULL DEFAULT false,
  "isDamagedBay" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "notes" TEXT,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TEXT,
  "deletedBy" TEXT,
  "deletionReason" TEXT,
  CONSTRAINT "warehouse_locations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "warehouse_locations_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "warehouse_locations_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "warehouse_locations_orgId_deletedAt_idx" ON "warehouse_locations" ("orgId", "deletedAt");
CREATE INDEX IF NOT EXISTS "warehouse_locations_orgId_warehouseId_idx" ON "warehouse_locations" ("orgId", "warehouseId");

CREATE TABLE IF NOT EXISTS "product_unit_conversions" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "branchId" TEXT,
  "schemaVersion" INTEGER NOT NULL DEFAULT 2,
  "name" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "productName" TEXT NOT NULL,
  "unitName" TEXT NOT NULL,
  "baseUnitName" TEXT NOT NULL,
  "conversionFactor" DECIMAL(18,4) NOT NULL,
  "barcode" TEXT,
  "isDefaultPurchaseUnit" BOOLEAN NOT NULL DEFAULT false,
  "isDefaultSalesUnit" BOOLEAN NOT NULL DEFAULT false,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TEXT,
  "deletedBy" TEXT,
  "deletionReason" TEXT,
  CONSTRAINT "product_unit_conversions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_unit_conversions_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "product_unit_conversions_orgId_deletedAt_idx" ON "product_unit_conversions" ("orgId", "deletedAt");
CREATE INDEX IF NOT EXISTS "product_unit_conversions_orgId_productId_idx" ON "product_unit_conversions" ("orgId", "productId");

-- 3. Inventory Cost Layers, Reservations & Operations
CREATE TABLE IF NOT EXISTS "inventory_cost_layers" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "branchId" TEXT,
  "schemaVersion" INTEGER NOT NULL DEFAULT 2,
  "date" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "warehouseName" TEXT NOT NULL,
  "locationId" TEXT,
  "productId" TEXT NOT NULL,
  "itemName" TEXT NOT NULL,
  "ownership" TEXT NOT NULL DEFAULT 'agency_owned',
  "batchNo" TEXT NOT NULL DEFAULT '',
  "expiryDate" TEXT,
  "sourceType" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
  "sourceRef" TEXT NOT NULL,
  "originalBaseQty" DECIMAL(18,4) NOT NULL,
  "remainingBaseQty" DECIMAL(18,4) NOT NULL,
  "unitCost" DECIMAL(18,4) NOT NULL,
  "allocatedExtraCostPerUnit" DECIMAL(18,4) NOT NULL DEFAULT 0,
  "totalValueRemaining" DECIMAL(18,2) NOT NULL,
  "currencyCode" TEXT NOT NULL DEFAULT 'YER',
  "status" TEXT NOT NULL DEFAULT 'active',
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TEXT,
  "deletedBy" TEXT,
  "deletionReason" TEXT,
  CONSTRAINT "inventory_cost_layers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_cost_layers_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "inventory_cost_layers_orgId_deletedAt_idx" ON "inventory_cost_layers" ("orgId", "deletedAt");
CREATE INDEX IF NOT EXISTS "inventory_cost_layers_orgId_warehouseId_productId_status_idx" ON "inventory_cost_layers" ("orgId", "warehouseId", "productId", "status");

CREATE TABLE IF NOT EXISTS "stock_reservations" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "branchId" TEXT,
  "schemaVersion" INTEGER NOT NULL DEFAULT 2,
  "reservationNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "warehouseName" TEXT NOT NULL,
  "locationId" TEXT,
  "productId" TEXT NOT NULL,
  "itemName" TEXT NOT NULL,
  "ownership" TEXT NOT NULL DEFAULT 'agency_owned',
  "batchNo" TEXT NOT NULL DEFAULT '',
  "unit" TEXT NOT NULL,
  "conversionFactor" DECIMAL(18,4) NOT NULL DEFAULT 1,
  "reservedQty" DECIMAL(18,4) NOT NULL,
  "reservedBaseQty" DECIMAL(18,4) NOT NULL,
  "consumedBaseQty" DECIMAL(18,4) NOT NULL DEFAULT 0,
  "remainingBaseQty" DECIMAL(18,4) NOT NULL,
  "sourceType" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
  "sourceRef" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "expiresAt" TEXT,
  "notes" TEXT,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TEXT,
  "deletedBy" TEXT,
  "deletionReason" TEXT,
  CONSTRAINT "stock_reservations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stock_reservations_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "stock_reservations_orgId_deletedAt_idx" ON "stock_reservations" ("orgId", "deletedAt");
CREATE INDEX IF NOT EXISTS "stock_reservations_orgId_warehouseId_productId_status_idx" ON "stock_reservations" ("orgId", "warehouseId", "productId", "status");
CREATE INDEX IF NOT EXISTS "stock_reservations_orgId_sourceId_idx" ON "stock_reservations" ("orgId", "sourceId");

CREATE TABLE IF NOT EXISTS "stock_transfers" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "branchId" TEXT,
  "schemaVersion" INTEGER NOT NULL DEFAULT 2,
  "transferNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "ownership" TEXT NOT NULL DEFAULT 'agency_owned',
  "fromWarehouseId" TEXT NOT NULL,
  "fromWarehouseName" TEXT NOT NULL,
  "toWarehouseId" TEXT NOT NULL,
  "toWarehouseName" TEXT NOT NULL,
  "driverName" TEXT,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "isPosted" BOOLEAN NOT NULL DEFAULT false,
  "notes" TEXT NOT NULL DEFAULT '',
  "lines" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TEXT,
  "deletedBy" TEXT,
  "deletionReason" TEXT,
  CONSTRAINT "stock_transfers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stock_transfers_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "stock_transfers_orgId_deletedAt_idx" ON "stock_transfers" ("orgId", "deletedAt");
CREATE INDEX IF NOT EXISTS "stock_transfers_orgId_transferNo_idx" ON "stock_transfers" ("orgId", "transferNo");

CREATE TABLE IF NOT EXISTS "stock_counts" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "branchId" TEXT,
  "schemaVersion" INTEGER NOT NULL DEFAULT 2,
  "countNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "warehouseName" TEXT NOT NULL,
  "ownership" TEXT NOT NULL DEFAULT 'agency_owned',
  "scopeNote" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'draft',
  "isPosted" BOOLEAN NOT NULL DEFAULT false,
  "journalEntryId" TEXT,
  "notes" TEXT NOT NULL DEFAULT '',
  "lines" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TEXT,
  "deletedBy" TEXT,
  "deletionReason" TEXT,
  CONSTRAINT "stock_counts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stock_counts_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "stock_counts_orgId_deletedAt_idx" ON "stock_counts" ("orgId", "deletedAt");
CREATE INDEX IF NOT EXISTS "stock_counts_orgId_countNo_idx" ON "stock_counts" ("orgId", "countNo");

CREATE TABLE IF NOT EXISTS "inventory_adjustments" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "branchId" TEXT,
  "schemaVersion" INTEGER NOT NULL DEFAULT 2,
  "adjustmentNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "warehouseName" TEXT NOT NULL,
  "adjustmentKind" TEXT NOT NULL,
  "ownership" TEXT NOT NULL DEFAULT 'agency_owned',
  "status" TEXT NOT NULL DEFAULT 'draft',
  "isPosted" BOOLEAN NOT NULL DEFAULT false,
  "journalEntryId" TEXT,
  "notes" TEXT NOT NULL DEFAULT '',
  "lines" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TEXT,
  "deletedBy" TEXT,
  "deletionReason" TEXT,
  CONSTRAINT "inventory_adjustments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_adjustments_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "inventory_adjustments_orgId_deletedAt_idx" ON "inventory_adjustments" ("orgId", "deletedAt");
CREATE INDEX IF NOT EXISTS "inventory_adjustments_orgId_adjustmentNo_idx" ON "inventory_adjustments" ("orgId", "adjustmentNo");

CREATE TABLE IF NOT EXISTS "ownership_conversions" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "branchId" TEXT,
  "schemaVersion" INTEGER NOT NULL DEFAULT 2,
  "conversionNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "warehouseName" TEXT NOT NULL,
  "consignmentId" TEXT,
  "consignmentRef" TEXT,
  "farmerId" TEXT NOT NULL,
  "farmerName" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "itemName" TEXT NOT NULL,
  "batchNo" TEXT NOT NULL DEFAULT '',
  "unit" TEXT NOT NULL,
  "baseUnit" TEXT NOT NULL,
  "conversionFactor" DECIMAL(18,4) NOT NULL DEFAULT 1,
  "qty" DECIMAL(18,4) NOT NULL,
  "baseQty" DECIMAL(18,4) NOT NULL,
  "agreedUnitPrice" DECIMAL(18,2) NOT NULL,
  "totalAmount" DECIMAL(18,2) NOT NULL,
  "currencyCode" TEXT NOT NULL DEFAULT 'YER',
  "exchangeRate" DECIMAL(18,6) NOT NULL DEFAULT 1,
  "paymentMode" TEXT NOT NULL DEFAULT 'credit_ap',
  "cashboxId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "isPosted" BOOLEAN NOT NULL DEFAULT false,
  "journalEntryId" TEXT,
  "notes" TEXT NOT NULL DEFAULT '',
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TEXT,
  "deletedBy" TEXT,
  "deletionReason" TEXT,
  CONSTRAINT "ownership_conversions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ownership_conversions_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "ownership_conversions_orgId_deletedAt_idx" ON "ownership_conversions" ("orgId", "deletedAt");
CREATE INDEX IF NOT EXISTS "ownership_conversions_orgId_conversionNo_idx" ON "ownership_conversions" ("orgId", "conversionNo");

-- 4. Commercial Purchasing
CREATE TABLE IF NOT EXISTS "purchase_requests" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "branchId" TEXT,
  "schemaVersion" INTEGER NOT NULL DEFAULT 2,
  "requestNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "requiredDate" TEXT,
  "requesterName" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "warehouseName" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "notes" TEXT NOT NULL DEFAULT '',
  "lines" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TEXT,
  "deletedBy" TEXT,
  "deletionReason" TEXT,
  CONSTRAINT "purchase_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "purchase_requests_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "purchase_requests_orgId_deletedAt_idx" ON "purchase_requests" ("orgId", "deletedAt");
CREATE INDEX IF NOT EXISTS "purchase_requests_orgId_requestNo_idx" ON "purchase_requests" ("orgId", "requestNo");

CREATE TABLE IF NOT EXISTS "purchase_orders" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "branchId" TEXT,
  "schemaVersion" INTEGER NOT NULL DEFAULT 2,
  "orderNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "expectedDate" TEXT,
  "supplierId" TEXT NOT NULL,
  "supplierName" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "warehouseName" TEXT NOT NULL,
  "purchaseRequestId" TEXT,
  "purchaseRequestNo" TEXT,
  "currencyCode" TEXT NOT NULL DEFAULT 'YER',
  "exchangeRate" DECIMAL(18,6) NOT NULL DEFAULT 1,
  "subtotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "discountTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "taxTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "netTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "notes" TEXT NOT NULL DEFAULT '',
  "lines" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TEXT,
  "deletedBy" TEXT,
  "deletionReason" TEXT,
  CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "purchase_orders_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "purchase_orders_orgId_deletedAt_idx" ON "purchase_orders" ("orgId", "deletedAt");
CREATE INDEX IF NOT EXISTS "purchase_orders_orgId_supplierId_idx" ON "purchase_orders" ("orgId", "supplierId");
CREATE INDEX IF NOT EXISTS "purchase_orders_orgId_orderNo_idx" ON "purchase_orders" ("orgId", "orderNo");

CREATE TABLE IF NOT EXISTS "goods_receipts" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "branchId" TEXT,
  "schemaVersion" INTEGER NOT NULL DEFAULT 2,
  "receiptNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "supplierId" TEXT NOT NULL,
  "supplierName" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "warehouseName" TEXT NOT NULL,
  "purchaseOrderId" TEXT,
  "purchaseOrderNo" TEXT,
  "deliveryNoteNo" TEXT,
  "currencyCode" TEXT NOT NULL DEFAULT 'YER',
  "exchangeRate" DECIMAL(18,6) NOT NULL DEFAULT 1,
  "totalAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "isPosted" BOOLEAN NOT NULL DEFAULT false,
  "journalEntryId" TEXT,
  "notes" TEXT NOT NULL DEFAULT '',
  "lines" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TEXT,
  "deletedBy" TEXT,
  "deletionReason" TEXT,
  CONSTRAINT "goods_receipts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "goods_receipts_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "goods_receipts_orgId_deletedAt_idx" ON "goods_receipts" ("orgId", "deletedAt");
CREATE INDEX IF NOT EXISTS "goods_receipts_orgId_supplierId_idx" ON "goods_receipts" ("orgId", "supplierId");
CREATE INDEX IF NOT EXISTS "goods_receipts_orgId_receiptNo_idx" ON "goods_receipts" ("orgId", "receiptNo");

CREATE TABLE IF NOT EXISTS "purchase_invoices" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "branchId" TEXT,
  "schemaVersion" INTEGER NOT NULL DEFAULT 2,
  "invoiceNo" TEXT NOT NULL,
  "supplierInvoiceNo" TEXT NOT NULL DEFAULT '',
  "date" TEXT NOT NULL,
  "dueDate" TEXT,
  "supplierId" TEXT NOT NULL,
  "supplierName" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "warehouseName" TEXT NOT NULL,
  "purchaseOrderId" TEXT,
  "goodsReceiptId" TEXT,
  "goodsReceiptNo" TEXT,
  "paymentType" TEXT NOT NULL DEFAULT 'آجل',
  "cashboxId" TEXT,
  "currencyCode" TEXT NOT NULL DEFAULT 'YER',
  "exchangeRate" DECIMAL(18,6) NOT NULL DEFAULT 1,
  "subtotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "discountTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "taxTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "additionalExpensesTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "expenseAllocationMethod" TEXT NOT NULL DEFAULT 'value',
  "netTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "paidAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "remainingAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "idempotencyKey" TEXT,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "isPosted" BOOLEAN NOT NULL DEFAULT false,
  "journalEntryId" TEXT,
  "reversedById" TEXT,
  "notes" TEXT NOT NULL DEFAULT '',
  "lines" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "additionalExpenses" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TEXT,
  "deletedBy" TEXT,
  "deletionReason" TEXT,
  CONSTRAINT "purchase_invoices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "purchase_invoices_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "purchase_invoices_orgId_deletedAt_idx" ON "purchase_invoices" ("orgId", "deletedAt");
CREATE INDEX IF NOT EXISTS "purchase_invoices_orgId_supplierId_date_idx" ON "purchase_invoices" ("orgId", "supplierId", "date");
CREATE INDEX IF NOT EXISTS "purchase_invoices_orgId_invoiceNo_idx" ON "purchase_invoices" ("orgId", "invoiceNo");

CREATE TABLE IF NOT EXISTS "purchase_returns" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "branchId" TEXT,
  "schemaVersion" INTEGER NOT NULL DEFAULT 2,
  "returnNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "supplierId" TEXT NOT NULL,
  "supplierName" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "warehouseName" TEXT NOT NULL,
  "originalInvoiceId" TEXT,
  "originalInvoiceNo" TEXT,
  "settlementMode" TEXT NOT NULL DEFAULT 'reduce_ap',
  "cashboxId" TEXT,
  "currencyCode" TEXT NOT NULL DEFAULT 'YER',
  "exchangeRate" DECIMAL(18,6) NOT NULL DEFAULT 1,
  "subtotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "taxTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "netTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "isPosted" BOOLEAN NOT NULL DEFAULT false,
  "journalEntryId" TEXT,
  "notes" TEXT NOT NULL DEFAULT '',
  "lines" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TEXT,
  "deletedBy" TEXT,
  "deletionReason" TEXT,
  CONSTRAINT "purchase_returns_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "purchase_returns_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "purchase_returns_orgId_deletedAt_idx" ON "purchase_returns" ("orgId", "deletedAt");
CREATE INDEX IF NOT EXISTS "purchase_returns_orgId_supplierId_idx" ON "purchase_returns" ("orgId", "supplierId");
CREATE INDEX IF NOT EXISTS "purchase_returns_orgId_returnNo_idx" ON "purchase_returns" ("orgId", "returnNo");

CREATE TABLE IF NOT EXISTS "supplier_notes" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "branchId" TEXT,
  "schemaVersion" INTEGER NOT NULL DEFAULT 2,
  "noteNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "noteType" TEXT NOT NULL,
  "supplierId" TEXT NOT NULL,
  "supplierName" TEXT NOT NULL,
  "purchaseInvoiceId" TEXT,
  "purchaseInvoiceNo" TEXT,
  "currencyCode" TEXT NOT NULL DEFAULT 'YER',
  "exchangeRate" DECIMAL(18,6) NOT NULL DEFAULT 1,
  "amount" DECIMAL(18,2) NOT NULL,
  "reason" TEXT NOT NULL DEFAULT '',
  "accountId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "isPosted" BOOLEAN NOT NULL DEFAULT false,
  "journalEntryId" TEXT,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TEXT,
  "deletedBy" TEXT,
  "deletionReason" TEXT,
  CONSTRAINT "supplier_notes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "supplier_notes_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "supplier_notes_orgId_deletedAt_idx" ON "supplier_notes" ("orgId", "deletedAt");
CREATE INDEX IF NOT EXISTS "supplier_notes_orgId_supplierId_idx" ON "supplier_notes" ("orgId", "supplierId");
CREATE INDEX IF NOT EXISTS "supplier_notes_orgId_noteNo_idx" ON "supplier_notes" ("orgId", "noteNo");

-- 5. Commercial Sales
CREATE TABLE IF NOT EXISTS "sales_quotations" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "branchId" TEXT,
  "schemaVersion" INTEGER NOT NULL DEFAULT 2,
  "quotationNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "validUntil" TEXT,
  "customerId" TEXT NOT NULL,
  "customerName" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "warehouseName" TEXT NOT NULL,
  "currencyCode" TEXT NOT NULL DEFAULT 'YER',
  "exchangeRate" DECIMAL(18,6) NOT NULL DEFAULT 1,
  "subtotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "discountTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "taxTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "netTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "notes" TEXT NOT NULL DEFAULT '',
  "lines" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TEXT,
  "deletedBy" TEXT,
  "deletionReason" TEXT,
  CONSTRAINT "sales_quotations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_quotations_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "sales_quotations_orgId_deletedAt_idx" ON "sales_quotations" ("orgId", "deletedAt");
CREATE INDEX IF NOT EXISTS "sales_quotations_orgId_quotationNo_idx" ON "sales_quotations" ("orgId", "quotationNo");

CREATE TABLE IF NOT EXISTS "sales_orders" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "branchId" TEXT,
  "schemaVersion" INTEGER NOT NULL DEFAULT 2,
  "orderNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "deliveryDate" TEXT,
  "customerId" TEXT NOT NULL,
  "customerName" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "warehouseName" TEXT NOT NULL,
  "quotationId" TEXT,
  "quotationNo" TEXT,
  "currencyCode" TEXT NOT NULL DEFAULT 'YER',
  "exchangeRate" DECIMAL(18,6) NOT NULL DEFAULT 1,
  "subtotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "discountTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "taxTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "netTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "autoReserveStock" BOOLEAN NOT NULL DEFAULT true,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "notes" TEXT NOT NULL DEFAULT '',
  "lines" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TEXT,
  "deletedBy" TEXT,
  "deletionReason" TEXT,
  CONSTRAINT "sales_orders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_orders_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "sales_orders_orgId_deletedAt_idx" ON "sales_orders" ("orgId", "deletedAt");
CREATE INDEX IF NOT EXISTS "sales_orders_orgId_customerId_idx" ON "sales_orders" ("orgId", "customerId");
CREATE INDEX IF NOT EXISTS "sales_orders_orgId_orderNo_idx" ON "sales_orders" ("orgId", "orderNo");

CREATE TABLE IF NOT EXISTS "sales_deliveries" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "branchId" TEXT,
  "schemaVersion" INTEGER NOT NULL DEFAULT 2,
  "deliveryNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "customerName" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "warehouseName" TEXT NOT NULL,
  "salesOrderId" TEXT,
  "salesOrderNo" TEXT,
  "currencyCode" TEXT NOT NULL DEFAULT 'YER',
  "exchangeRate" DECIMAL(18,6) NOT NULL DEFAULT 1,
  "totalCogs" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "isPosted" BOOLEAN NOT NULL DEFAULT false,
  "journalEntryId" TEXT,
  "notes" TEXT NOT NULL DEFAULT '',
  "lines" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TEXT,
  "deletedBy" TEXT,
  "deletionReason" TEXT,
  CONSTRAINT "sales_deliveries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_deliveries_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "sales_deliveries_orgId_deletedAt_idx" ON "sales_deliveries" ("orgId", "deletedAt");
CREATE INDEX IF NOT EXISTS "sales_deliveries_orgId_customerId_idx" ON "sales_deliveries" ("orgId", "customerId");
CREATE INDEX IF NOT EXISTS "sales_deliveries_orgId_deliveryNo_idx" ON "sales_deliveries" ("orgId", "deliveryNo");

CREATE TABLE IF NOT EXISTS "commercial_sales_invoices" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "branchId" TEXT,
  "schemaVersion" INTEGER NOT NULL DEFAULT 2,
  "invoiceNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "dueDate" TEXT,
  "customerId" TEXT NOT NULL,
  "customerName" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "warehouseName" TEXT NOT NULL,
  "salesOrderId" TEXT,
  "salesDeliveryId" TEXT,
  "salesDeliveryNo" TEXT,
  "salespersonName" TEXT,
  "paymentType" TEXT NOT NULL DEFAULT 'نقد',
  "cashboxId" TEXT,
  "currencyCode" TEXT NOT NULL DEFAULT 'YER',
  "exchangeRate" DECIMAL(18,6) NOT NULL DEFAULT 1,
  "subtotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "lineDiscountTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "headerDiscount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "taxTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "additionalFees" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "netTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "paidAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "remainingAmount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "totalCogs" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "grossProfit" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "profitMarginPercent" DECIMAL(10,4) NOT NULL DEFAULT 0,
  "idempotencyKey" TEXT,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "isPosted" BOOLEAN NOT NULL DEFAULT false,
  "journalEntryId" TEXT,
  "reversedById" TEXT,
  "notes" TEXT NOT NULL DEFAULT '',
  "lines" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TEXT,
  "deletedBy" TEXT,
  "deletionReason" TEXT,
  CONSTRAINT "commercial_sales_invoices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "commercial_sales_invoices_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "commercial_sales_invoices_orgId_deletedAt_idx" ON "commercial_sales_invoices" ("orgId", "deletedAt");
CREATE INDEX IF NOT EXISTS "commercial_sales_invoices_orgId_customerId_date_idx" ON "commercial_sales_invoices" ("orgId", "customerId", "date");
CREATE INDEX IF NOT EXISTS "commercial_sales_invoices_orgId_invoiceNo_idx" ON "commercial_sales_invoices" ("orgId", "invoiceNo");

CREATE TABLE IF NOT EXISTS "sales_returns" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "branchId" TEXT,
  "schemaVersion" INTEGER NOT NULL DEFAULT 2,
  "returnNo" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "customerName" TEXT NOT NULL,
  "warehouseId" TEXT NOT NULL,
  "warehouseName" TEXT NOT NULL,
  "originalInvoiceId" TEXT,
  "originalInvoiceNo" TEXT,
  "refundMode" TEXT NOT NULL DEFAULT 'reduce_ar',
  "cashboxId" TEXT,
  "currencyCode" TEXT NOT NULL DEFAULT 'YER',
  "exchangeRate" DECIMAL(18,6) NOT NULL DEFAULT 1,
  "subtotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "taxTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "netTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "totalCogsRestored" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "isPosted" BOOLEAN NOT NULL DEFAULT false,
  "journalEntryId" TEXT,
  "notes" TEXT NOT NULL DEFAULT '',
  "lines" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TEXT,
  "deletedBy" TEXT,
  "deletionReason" TEXT,
  CONSTRAINT "sales_returns_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_returns_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "sales_returns_orgId_deletedAt_idx" ON "sales_returns" ("orgId", "deletedAt");
CREATE INDEX IF NOT EXISTS "sales_returns_orgId_customerId_idx" ON "sales_returns" ("orgId", "customerId");
CREATE INDEX IF NOT EXISTS "sales_returns_orgId_returnNo_idx" ON "sales_returns" ("orgId", "returnNo");

CREATE TABLE IF NOT EXISTS "document_sequences" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "branchId" TEXT,
  "schemaVersion" INTEGER NOT NULL DEFAULT 2,
  "docType" TEXT NOT NULL,
  "prefix" TEXT NOT NULL,
  "nextNumber" INTEGER NOT NULL DEFAULT 1,
  "padding" INTEGER NOT NULL DEFAULT 4,
  "fiscalYear" TEXT,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "deletedAt" TEXT,
  "deletedBy" TEXT,
  "deletionReason" TEXT,
  CONSTRAINT "document_sequences_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "document_sequences_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "companies"("orgId") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "document_sequences_orgId_deletedAt_idx" ON "document_sequences" ("orgId", "deletedAt");
CREATE INDEX IF NOT EXISTS "document_sequences_orgId_docType_idx" ON "document_sequences" ("orgId", "docType");
