import {
  ChartAccount,
  CommercialSalesInvoice,
  CommercialSalesLine,
  ExpenseAllocationMethod,
  GoodsReceipt,
  InventoryAdjustment,
  InventoryCostLayer,
  InventoryMovement,
  InventoryValuationMethod,
  JournalEntry,
  JournalEntryLine,
  MeasureUnit,
  OwnershipConversion,
  ProduceItem,
  ProductUnitConversion,
  PurchaseAdditionalExpense,
  PurchaseInvoice,
  PurchaseLineBase,
  PurchaseReturn,
  SalesDelivery,
  SalesReturn,
  StockCount,
  StockOwnership,
  StockReservation,
  SupplierNote,
  Warehouse,
} from '../types/accounting';
import { generateUuid, roundDecimal, roundMoney } from './format';

export interface WarehouseStockPosition {
  key: string;
  warehouseId: string;
  warehouseName: string;
  locationId: string;
  productId: string;
  itemName: string;
  baseUnit: string;
  ownership: StockOwnership;
  batchNo: string;
  expiryDate?: string;
  physicalAvailableQty: number;
  underInspectionQty: number;
  damagedQty: number;
  nonSellableQty: number;
  totalPhysicalQty: number;
  reservedQty: number;
  availableToSellQty: number;
  avgUnitCost: number;
  totalStockValue: number;
  minStock: number;
  reorderPoint: number;
  maxStock: number;
  belowMin: boolean;
  atReorder: boolean;
  aboveMax: boolean;
}

export function normalizeTextKey(val?: string): string {
  return String(val || '').trim().toLowerCase();
}

export function resolveConversionFactor(params: {
  productId?: string;
  itemName?: string;
  unitName: string;
  defaultUnit?: string;
  conversions?: ProductUnitConversion[];
  measureUnits?: MeasureUnit[];
}): { factor: number; baseUnit: string } {
  const {
    productId,
    itemName,
    unitName,
    defaultUnit = '',
    conversions = [],
    measureUnits = [],
  } = params;
  const cleanUnit = String(unitName || defaultUnit).trim();
  const cleanBase = String(defaultUnit || cleanUnit).trim();

  if (!cleanUnit || cleanUnit === cleanBase) {
    return { factor: 1, baseUnit: cleanBase || cleanUnit };
  }

  const matched = conversions.find(
    (c) =>
      !c.deletedAt &&
      c.isActive !== false &&
      ((productId && c.productId === productId) ||
        (itemName && normalizeTextKey(c.productName) === normalizeTextKey(itemName))) &&
      normalizeTextKey(c.unitName) === normalizeTextKey(cleanUnit)
  );
  if (matched && Number(matched.conversionFactor) > 0) {
    return {
      factor: roundDecimal(Number(matched.conversionFactor), 4),
      baseUnit: matched.baseUnitName || cleanBase,
    };
  }

  const uTx = measureUnits.find(
    (u) => !u.deletedAt && normalizeTextKey(u.name) === normalizeTextKey(cleanUnit)
  );
  const uBase = measureUnits.find(
    (u) => !u.deletedAt && normalizeTextKey(u.name) === normalizeTextKey(cleanBase)
  );
  if (uTx && uBase && Number(uTx.approxKg) > 0 && Number(uBase.approxKg) > 0) {
    return {
      factor: roundDecimal(Number(uTx.approxKg) / Number(uBase.approxKg), 4),
      baseUnit: cleanBase,
    };
  }

  return { factor: 1, baseUnit: cleanBase || cleanUnit };
}

export function toBaseQuantity(qty: number, conversionFactor = 1): number {
  const q = Number(qty) || 0;
  const f = Number(conversionFactor) > 0 ? Number(conversionFactor) : 1;
  return roundDecimal(q * f, 4);
}

export function fromBaseQuantity(baseQty: number, conversionFactor = 1): number {
  const q = Number(baseQty) || 0;
  const f = Number(conversionFactor) > 0 ? Number(conversionFactor) : 1;
  return roundDecimal(q / f, 4);
}

export function computeWarehouseStockPositions(params: {
  movements: InventoryMovement[];
  reservations?: StockReservation[];
  warehouses?: Warehouse[];
  produceItems?: ProduceItem[];
  costLayers?: InventoryCostLayer[];
}): WarehouseStockPosition[] {
  const {
    movements,
    reservations = [],
    warehouses = [],
    produceItems = [],
    costLayers = [],
  } = params;

  const whById = new Map(warehouses.filter((w) => !w.deletedAt).map((w) => [w.id, w]));
  const whByName = new Map(
    warehouses.filter((w) => !w.deletedAt).map((w) => [normalizeTextKey(w.name), w])
  );
  const itemById = new Map(produceItems.filter((p) => !p.deletedAt).map((p) => [p.id, p]));
  const itemByName = new Map(
    produceItems.filter((p) => !p.deletedAt).map((p) => [normalizeTextKey(p.name), p])
  );

  interface Bucket {
    warehouseId: string;
    warehouseName: string;
    locationId: string;
    productId: string;
    itemName: string;
    baseUnit: string;
    ownership: StockOwnership;
    batchNo: string;
    expiryDate?: string;
    availableNet: number;
    underInspectionNet: number;
    damagedNet: number;
    nonSellableNet: number;
    reservedQty: number;
    valueAccum: number;
    minStock: number;
    reorderPoint: number;
    maxStock: number;
  }

  const buckets = new Map<string, Bucket>();

  const ensureBucket = (seed: {
    warehouseId?: string;
    warehouseName: string;
    locationId?: string;
    productId?: string;
    itemName: string;
    baseUnit: string;
    ownership: StockOwnership;
    batchNo: string;
    expiryDate?: string;
  }): Bucket => {
    const wh =
      (seed.warehouseId && whById.get(seed.warehouseId)) ||
      whByName.get(normalizeTextKey(seed.warehouseName));
    const resolvedWhId = wh?.id || seed.warehouseId || seed.warehouseName || 'wh_main';
    const resolvedWhName = wh?.name || seed.warehouseName || 'المخزن الرئيسي';

    const prod =
      (seed.productId && itemById.get(seed.productId)) ||
      itemByName.get(normalizeTextKey(seed.itemName));
    const resolvedProdId = prod?.id || seed.productId || seed.itemName;
    const resolvedItemName = prod?.name || seed.itemName;
    const resolvedBaseUnit = prod?.defaultUnit || seed.baseUnit || 'وحدة';
    const resolvedLocationId = seed.locationId || '';
    const resolvedBatchNo = seed.batchNo || '';

    const key = `${resolvedWhId}::${resolvedLocationId}::${resolvedProdId}::${seed.ownership}::${resolvedBatchNo}`;
    let b = buckets.get(key);
    if (!b) {
      b = {
        warehouseId: resolvedWhId,
        warehouseName: resolvedWhName,
        locationId: resolvedLocationId,
        productId: resolvedProdId,
        itemName: resolvedItemName,
        baseUnit: resolvedBaseUnit,
        ownership: seed.ownership,
        batchNo: resolvedBatchNo,
        expiryDate: seed.expiryDate,
        availableNet: 0,
        underInspectionNet: 0,
        damagedNet: 0,
        nonSellableNet: 0,
        reservedQty: 0,
        valueAccum: 0,
        minStock: Number(prod?.minStock || 0),
        reorderPoint: Number(prod?.reorderPoint || 0),
        maxStock: Number(prod?.maxStock || 0),
      };
      buckets.set(key, b);
    }
    if (!b.expiryDate && seed.expiryDate) {
      b.expiryDate = seed.expiryDate;
    }
    return b;
  };

  // Sort chronologically so weighted-average value tracking follows ledger order
  const orderedMovements = movements
    .filter((m) => !m.deletedAt && m.status === 'posted')
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

  for (const m of orderedMovements) {
    const b = ensureBucket({
      warehouseId: m.warehouseId,
      warehouseName: m.warehouse,
      locationId: m.locationId,
      productId: m.productId,
      itemName: m.item,
      baseUnit: m.baseUnit || m.unit,
      ownership: m.ownership,
      batchNo: m.batchNo || '',
      expiryDate: m.expiryDate,
    });

    const factor = Number(m.conversionFactor) > 0 ? Number(m.conversionFactor) : 1;
    const baseIn =
      typeof m.baseQtyIn === 'number'
        ? Number(m.baseQtyIn)
        : roundDecimal((Number(m.qtyIn) || 0) * factor, 4);
    const baseOut =
      typeof m.baseQtyOut === 'number'
        ? Number(m.baseQtyOut)
        : roundDecimal((Number(m.qtyOut) || 0) * factor, 4);

    const qStatus =
      m.qualityStatus ||
      (m.type === 'damage' || m.type === 'loss' ? 'damaged' : 'available');

    if (m.type === 'damage' || m.type === 'loss') {
      if (baseOut > 0) {
        b.availableNet = roundDecimal(b.availableNet - baseOut, 4);
        b.damagedNet = roundDecimal(b.damagedNet + baseOut, 4);
      } else if (baseIn > 0) {
        b.damagedNet = roundDecimal(b.damagedNet + baseIn, 4);
      }
    } else if (qStatus === 'under_inspection') {
      b.underInspectionNet = roundDecimal(b.underInspectionNet + baseIn - baseOut, 4);
    } else if (qStatus === 'damaged') {
      b.damagedNet = roundDecimal(b.damagedNet + baseIn - baseOut, 4);
    } else if (qStatus === 'non_sellable') {
      b.nonSellableNet = roundDecimal(b.nonSellableNet + baseIn - baseOut, 4);
    } else {
      b.availableNet = roundDecimal(b.availableNet + baseIn - baseOut, 4);
    }

    // Strict ownership rule: consignment goods NEVER hold agency asset valuation
    if (m.ownership === 'agency_owned') {
      const unitBaseCost = Number(m.unitCost) > 0 ? Number(m.unitCost) / factor : 0;
      const inVal = roundMoney(baseIn * unitBaseCost);
      const outVal =
        typeof m.cogsAmount === 'number' && m.cogsAmount > 0
          ? roundMoney(m.cogsAmount)
          : roundMoney(baseOut * unitBaseCost);
      if (m.type === 'damage' || m.type === 'loss') {
        b.valueAccum = roundMoney(Math.max(0, b.valueAccum - outVal));
      } else if (qStatus !== 'damaged') {
        b.valueAccum = roundMoney(Math.max(0, b.valueAccum + inVal - outVal));
      }
    }
  }

  for (const r of reservations) {
    if (r.deletedAt) continue;
    if (r.status !== 'active' && r.status !== 'partially_consumed') continue;
    if ((Number(r.remainingBaseQty) || 0) <= 0) continue;
    const b = ensureBucket({
      warehouseId: r.warehouseId,
      warehouseName: r.warehouseName,
      locationId: r.locationId,
      productId: r.productId,
      itemName: r.itemName,
      baseUnit: r.unit,
      ownership: r.ownership,
      batchNo: r.batchNo || '',
    });
    b.reservedQty = roundDecimal(b.reservedQty + Number(r.remainingBaseQty), 4);
  }

  // If FIFO cost layers exist for a bucket, prefer exact remaining FIFO value sum
  const layerValueMap = new Map<string, number>();
  for (const layer of costLayers) {
    if (layer.deletedAt || layer.status !== 'active' || layer.remainingBaseQty <= 0) continue;
    const prod =
      itemById.get(layer.productId) || itemByName.get(normalizeTextKey(layer.itemName));
    const wh =
      whById.get(layer.warehouseId) || whByName.get(normalizeTextKey(layer.warehouseName));
    const key = `${wh?.id || layer.warehouseId}::${layer.locationId || ''}::${prod?.id || layer.productId}::agency_owned::${layer.batchNo || ''}`;
    const remainingVal =
      typeof layer.totalValueRemaining === 'number' && layer.totalValueRemaining > 0
        ? layer.totalValueRemaining
        : roundMoney(layer.remainingBaseQty * (layer.unitCost + (layer.allocatedExtraCostPerUnit || 0)));
    layerValueMap.set(key, roundMoney((layerValueMap.get(key) || 0) + remainingVal));
  }

  const results: WarehouseStockPosition[] = [];
  for (const [key, b] of buckets.entries()) {
    const physicalAvailableQty = roundDecimal(b.availableNet, 4);
    const underInspectionQty = roundDecimal(Math.max(0, b.underInspectionNet), 4);
    const damagedQty = roundDecimal(Math.max(0, b.damagedNet), 4);
    const nonSellableQty = roundDecimal(Math.max(0, b.nonSellableNet), 4);
    const totalPhysicalQty = roundDecimal(
      physicalAvailableQty + underInspectionQty + damagedQty + nonSellableQty,
      4
    );
    const reservedQty = roundDecimal(b.reservedQty, 4);
    const availableToSellQty = roundDecimal(Math.max(0, physicalAvailableQty - reservedQty), 4);

    let totalStockValue = 0;
    let avgUnitCost = 0;
    if (b.ownership === 'agency_owned' && physicalAvailableQty > 0) {
      const prod = itemById.get(b.productId) || itemByName.get(normalizeTextKey(b.itemName));
      const layerVal = layerValueMap.get(key);
      totalStockValue = roundMoney(
        prod?.valuationMethod === 'fifo' && layerVal !== undefined && layerVal > 0
          ? layerVal
          : Math.max(0, b.valueAccum)
      );
      avgUnitCost = roundDecimal(totalStockValue / physicalAvailableQty, 4);
    }

    results.push({
      key,
      warehouseId: b.warehouseId,
      warehouseName: b.warehouseName,
      locationId: b.locationId,
      productId: b.productId,
      itemName: b.itemName,
      baseUnit: b.baseUnit,
      ownership: b.ownership,
      batchNo: b.batchNo,
      expiryDate: b.expiryDate,
      physicalAvailableQty,
      underInspectionQty,
      damagedQty,
      nonSellableQty,
      totalPhysicalQty,
      reservedQty,
      availableToSellQty,
      avgUnitCost,
      totalStockValue,
      minStock: b.minStock,
      reorderPoint: b.reorderPoint,
      maxStock: b.maxStock,
      belowMin: b.minStock > 0 && physicalAvailableQty < b.minStock,
      atReorder: b.reorderPoint > 0 && physicalAvailableQty <= b.reorderPoint,
      aboveMax: b.maxStock > 0 && physicalAvailableQty > b.maxStock,
    });
  }

  return results.sort(
    (a, b) =>
      a.warehouseName.localeCompare(b.warehouseName, 'ar') ||
      a.itemName.localeCompare(b.itemName, 'ar')
  );
}

export function computeMovingWeightedAverageCost(
  currentQty: number,
  currentValue: number,
  addedQty: number,
  addedTotalCost: number
): number {
  const safeCurQty = Math.max(0, Number(currentQty) || 0);
  const safeCurVal = Math.max(0, Number(currentValue) || 0);
  const safeAddQty = Math.max(0, Number(addedQty) || 0);
  const safeAddVal = Math.max(0, Number(addedTotalCost) || 0);
  const nextQty = safeCurQty + safeAddQty;
  if (nextQty <= 0) return 0;
  return roundDecimal((safeCurVal + safeAddVal) / nextQty, 4);
}

export interface LayerConsumptionResult {
  totalCogs: number;
  avgUnitCost: number;
  consumedLayers: {
    layerId: string;
    qtyConsumed: number;
    remainingBaseQty: number;
    unitCost: number;
    costAmount: number;
  }[];
}

export function consumeCommercialStockCost(params: {
  valuationMethod: InventoryValuationMethod;
  currentPhysicalQty: number;
  currentStockValue: number;
  costLayers: InventoryCostLayer[];
  consumeBaseQty: number;
  fallbackUnitCost?: number;
}): LayerConsumptionResult {
  const {
    valuationMethod,
    currentPhysicalQty,
    currentStockValue,
    costLayers,
    consumeBaseQty,
    fallbackUnitCost = 0,
  } = params;

  const targetQty = roundDecimal(Math.max(0, Number(consumeBaseQty) || 0), 4);
  if (targetQty <= 0) {
    return { totalCogs: 0, avgUnitCost: 0, consumedLayers: [] };
  }

  const wacUnitCost =
    currentPhysicalQty > 0
      ? roundDecimal(Math.max(0, currentStockValue) / currentPhysicalQty, 4)
      : Math.max(0, Number(fallbackUnitCost) || 0);

  if (valuationMethod === 'fifo') {
    const activeLayers = costLayers
      .filter((l) => !l.deletedAt && l.status === 'active' && l.remainingBaseQty > 0)
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

    if (activeLayers.length > 0) {
      let remainingNeeded = targetQty;
      let totalCogs = 0;
      const consumedLayers: LayerConsumptionResult['consumedLayers'] = [];

      for (const layer of activeLayers) {
        if (remainingNeeded <= 0) break;
        const take = roundDecimal(Math.min(remainingNeeded, layer.remainingBaseQty), 4);
        const effCost = roundDecimal(
          (Number(layer.unitCost) || 0) + (Number(layer.allocatedExtraCostPerUnit) || 0),
          4
        );
        const costAmt =
          take >= layer.remainingBaseQty && layer.totalValueRemaining > 0
            ? roundMoney(layer.totalValueRemaining)
            : roundMoney(take * effCost);
        totalCogs = roundMoney(totalCogs + costAmt);
        remainingNeeded = roundDecimal(remainingNeeded - take, 4);
        consumedLayers.push({
          layerId: layer.id,
          qtyConsumed: take,
          remainingBaseQty: roundDecimal(layer.remainingBaseQty - take, 4),
          unitCost: effCost,
          costAmount: costAmt,
        });
      }

      if (remainingNeeded > 0) {
        totalCogs = roundMoney(totalCogs + remainingNeeded * wacUnitCost);
      }

      return {
        totalCogs,
        avgUnitCost: roundDecimal(totalCogs / targetQty, 4),
        consumedLayers,
      };
    }
  }

  // Moving weighted average fallback or selected policy
  const totalCogs =
    currentPhysicalQty > 0 && targetQty >= currentPhysicalQty
      ? roundMoney(Math.max(0, currentStockValue))
      : roundMoney(targetQty * wacUnitCost);
  const wacAvgUnit = roundDecimal(totalCogs / targetQty, 4);

  const activeLayers = costLayers
    .filter((l) => !l.deletedAt && l.status === 'active' && l.remainingBaseQty > 0)
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

  let remainingNeeded = targetQty;
  const consumedLayers: LayerConsumptionResult['consumedLayers'] = [];
  for (const layer of activeLayers) {
    if (remainingNeeded <= 0) break;
    const take = roundDecimal(Math.min(remainingNeeded, layer.remainingBaseQty), 4);
    const effCost = roundDecimal(
      (Number(layer.unitCost) || 0) + (Number(layer.allocatedExtraCostPerUnit) || 0),
      4
    );
    consumedLayers.push({
      layerId: layer.id,
      qtyConsumed: take,
      remainingBaseQty: roundDecimal(layer.remainingBaseQty - take, 4),
      unitCost: effCost,
      costAmount: roundMoney(take * wacAvgUnit),
    });
    remainingNeeded = roundDecimal(remainingNeeded - take, 4);
  }

  return {
    totalCogs,
    avgUnitCost: wacAvgUnit,
    consumedLayers,
  };
}

export function allocateAdditionalPurchaseExpenses(params: {
  lines: PurchaseLineBase[];
  additionalExpenses: PurchaseAdditionalExpense[];
  defaultMethod?: ExpenseAllocationMethod;
}): {
  lines: PurchaseLineBase[];
  additionalExpensesTotal: number;
} {
  const { lines, additionalExpenses, defaultMethod = 'value' } = params;
  const totalExpenses = roundMoney(
    additionalExpenses.reduce((sum, e) => sum + Math.max(0, Number(e.amount) || 0), 0)
  );
  if (lines.length === 0 || totalExpenses <= 0) {
    return {
      additionalExpensesTotal: totalExpenses,
      lines: lines.map((l) => {
        const baseQ = Number(l.baseQty) > 0 ? Number(l.baseQty) : Number(l.qty) || 1;
        return {
          ...l,
          allocatedExtraCost: 0,
          effectiveUnitCost: roundDecimal((Number(l.lineTotal) || 0) / baseQ, 4),
        };
      }),
    };
  }

  const effectiveMethod = additionalExpenses[0]?.allocationMethod || defaultMethod;
  const weights = lines.map((l) => {
    if (effectiveMethod === 'manual') return Math.max(0, Number(l.allocatedExtraCost) || 0);
    if (effectiveMethod === 'qty') return Math.max(0, Number(l.baseQty) || Number(l.qty) || 0);
    // 'value' or 'weight' fallback to line net base value
    return Math.max(0, Number(l.lineTotal) || 0);
  });
  const totalWeight = weights.reduce((s, w) => s + w, 0);

  if (effectiveMethod === 'manual' && totalWeight > 0) {
    return {
      additionalExpensesTotal: totalExpenses,
      lines: lines.map((l) => {
        const alloc = roundMoney(Math.max(0, Number(l.allocatedExtraCost) || 0));
        const baseQ = Number(l.baseQty) > 0 ? Number(l.baseQty) : Number(l.qty) || 1;
        return {
          ...l,
          allocatedExtraCost: alloc,
          effectiveUnitCost: roundDecimal(((Number(l.lineTotal) || 0) + alloc) / baseQ, 4),
        };
      }),
    };
  }

  let runningAllocated = 0;
  const lastPositiveIdx = weights.reduce((acc, w, idx) => (w > 0 ? idx : acc), lines.length - 1);

  const nextLines = lines.map((l, idx) => {
    const w = weights[idx];
    let alloc = 0;
    if (totalWeight > 0 && w > 0) {
      if (idx === lastPositiveIdx) {
        alloc = roundMoney(Math.max(0, totalExpenses - runningAllocated));
      } else {
        alloc = roundMoney((totalExpenses * w) / totalWeight);
        runningAllocated = roundMoney(runningAllocated + alloc);
      }
    }
    const baseQ = Number(l.baseQty) > 0 ? Number(l.baseQty) : Number(l.qty) || 1;
    const effectiveUnitCost = roundDecimal(((Number(l.lineTotal) || 0) + alloc) / baseQ, 4);
    return {
      ...l,
      allocatedExtraCost: alloc,
      effectiveUnitCost,
    };
  });

  return { lines: nextLines, additionalExpensesTotal: totalExpenses };
}

export function calculatePurchaseLineTotals(line: Partial<PurchaseLineBase>): PurchaseLineBase {
  const qty = Math.max(0, roundDecimal(Number(line.qty) || 0, 4));
  const factor = Number(line.conversionFactor) > 0 ? Number(line.conversionFactor) : 1;
  const baseQty = roundDecimal(qty * factor, 4);
  const unitPrice = Math.max(0, roundMoney(Number(line.unitPrice) || 0));
  const gross = roundMoney(qty * unitPrice);
  const discountPercent = Math.max(0, Math.min(100, Number(line.discountPercent) || 0));
  const discountAmount =
    Number(line.discountAmount) > 0 && discountPercent === 0
      ? roundMoney(Number(line.discountAmount))
      : roundMoney((gross * discountPercent) / 100);
  const taxable = roundMoney(Math.max(0, gross - discountAmount));
  const taxRate = Math.max(0, Number(line.taxRate) || 0);
  const taxAmount =
    Number(line.taxAmount) > 0 && taxRate === 0
      ? roundMoney(Number(line.taxAmount))
      : roundMoney((taxable * taxRate) / 100);
  const lineTotal = roundMoney(taxable + taxAmount);
  const allocatedExtraCost = roundMoney(Math.max(0, Number(line.allocatedExtraCost) || 0));
  const effectiveUnitCost =
    baseQty > 0 ? roundDecimal((lineTotal + allocatedExtraCost) / baseQty, 4) : 0;

  return {
    id: line.id || generateUuid(),
    productId: String(line.productId || ''),
    itemName: String(line.itemName || ''),
    unit: String(line.unit || ''),
    baseUnit: String(line.baseUnit || line.unit || ''),
    conversionFactor: factor,
    qty,
    baseQty,
    unitPrice,
    discountPercent,
    discountAmount,
    taxRate,
    taxAmount,
    lineTotal,
    allocatedExtraCost,
    effectiveUnitCost,
    warehouseId: line.warehouseId,
    warehouseName: line.warehouseName,
    locationId: line.locationId,
    batchNo: line.batchNo || '',
    expiryDate: line.expiryDate,
    qualityStatus: line.qualityStatus || 'available',
    notes: line.notes,
  };
}

export function calculatePurchaseInvoiceTotals(params: {
  lines: PurchaseLineBase[];
  additionalExpenses?: PurchaseAdditionalExpense[];
  defaultAllocationMethod?: ExpenseAllocationMethod;
  paidAmount?: number;
}) {
  const normalizedLines = params.lines.map(calculatePurchaseLineTotals);
  const { lines: allocatedLines, additionalExpensesTotal } = allocateAdditionalPurchaseExpenses({
    lines: normalizedLines,
    additionalExpenses: params.additionalExpenses || [],
    defaultMethod: params.defaultAllocationMethod || 'value',
  });
  const subtotal = roundMoney(
    allocatedLines.reduce((s, l) => s + roundMoney(l.qty * l.unitPrice), 0)
  );
  const discountTotal = roundMoney(allocatedLines.reduce((s, l) => s + l.discountAmount, 0));
  const taxTotal = roundMoney(allocatedLines.reduce((s, l) => s + l.taxAmount, 0));
  const goodsNetTotal = roundMoney(allocatedLines.reduce((s, l) => s + l.lineTotal, 0));
  const netTotal = roundMoney(goodsNetTotal + additionalExpensesTotal);
  const paidAmount = roundMoney(Math.max(0, Number(params.paidAmount) || 0));
  const remainingAmount = roundMoney(Math.max(0, netTotal - paidAmount));
  return {
    lines: allocatedLines,
    subtotal,
    discountTotal,
    taxTotal,
    additionalExpensesTotal,
    goodsNetTotal,
    netTotal,
    paidAmount,
    remainingAmount,
  };
}

export function calculateCommercialSalesLineTotals(
  line: Partial<CommercialSalesLine>
): CommercialSalesLine {
  const qty = Math.max(0, roundDecimal(Number(line.qty) || 0, 4));
  const factor = Number(line.conversionFactor) > 0 ? Number(line.conversionFactor) : 1;
  const baseQty = roundDecimal(qty * factor, 4);
  const unitPrice = Math.max(0, roundMoney(Number(line.unitPrice) || 0));
  const gross = roundMoney(qty * unitPrice);
  const discountPercent = Math.max(0, Math.min(100, Number(line.discountPercent) || 0));
  const discountAmount =
    Number(line.discountAmount) > 0 && discountPercent === 0
      ? roundMoney(Number(line.discountAmount))
      : roundMoney((gross * discountPercent) / 100);
  const taxable = roundMoney(Math.max(0, gross - discountAmount));
  const taxRate = Math.max(0, Number(line.taxRate) || 0);
  const taxAmount =
    Number(line.taxAmount) > 0 && taxRate === 0
      ? roundMoney(Number(line.taxAmount))
      : roundMoney((taxable * taxRate) / 100);
  const lineTotal = roundMoney(taxable + taxAmount);
  const unitCost = Math.max(0, roundDecimal(Number(line.unitCost) || 0, 4));
  const cogsAmount =
    Number(line.cogsAmount) > 0
      ? roundMoney(Number(line.cogsAmount))
      : roundMoney(baseQty * unitCost);
  const grossProfit = roundMoney(taxable - cogsAmount);

  return {
    id: line.id || generateUuid(),
    productId: String(line.productId || ''),
    itemName: String(line.itemName || ''),
    unit: String(line.unit || ''),
    baseUnit: String(line.baseUnit || line.unit || ''),
    conversionFactor: factor,
    qty,
    baseQty,
    unitPrice,
    discountPercent,
    discountAmount,
    taxRate,
    taxAmount,
    lineTotal,
    unitCost,
    cogsAmount,
    grossProfit,
    warehouseId: line.warehouseId,
    warehouseName: line.warehouseName,
    locationId: line.locationId,
    batchNo: line.batchNo || '',
    reservationId: line.reservationId,
    deliveryCondition: line.deliveryCondition || 'saleable',
    notes: line.notes,
  };
}

export function calculateCommercialSalesInvoiceTotals(params: {
  lines: CommercialSalesLine[];
  headerDiscount?: number;
  additionalFees?: number;
  paidAmount?: number;
}) {
  const lines = params.lines.map(calculateCommercialSalesLineTotals);
  const subtotal = roundMoney(lines.reduce((s, l) => s + roundMoney(l.qty * l.unitPrice), 0));
  const lineDiscountTotal = roundMoney(lines.reduce((s, l) => s + l.discountAmount, 0));
  const headerDiscount = roundMoney(Math.max(0, Number(params.headerDiscount) || 0));
  const taxTotal = roundMoney(lines.reduce((s, l) => s + l.taxAmount, 0));
  const additionalFees = roundMoney(Math.max(0, Number(params.additionalFees) || 0));
  const linesTotal = roundMoney(lines.reduce((s, l) => s + l.lineTotal, 0));
  const netTotal = roundMoney(Math.max(0, linesTotal - headerDiscount + additionalFees));
  const paidAmount = roundMoney(Math.max(0, Number(params.paidAmount) || 0));
  const remainingAmount = roundMoney(Math.max(0, netTotal - paidAmount));
  const totalCogs = roundMoney(lines.reduce((s, l) => s + l.cogsAmount, 0));
  const revenueExcludingTax = roundMoney(Math.max(0, netTotal - taxTotal));
  const grossProfit = roundMoney(revenueExcludingTax - totalCogs);
  const profitMarginPercent =
    revenueExcludingTax > 0 ? roundDecimal((grossProfit / revenueExcludingTax) * 100, 2) : 0;

  return {
    lines,
    subtotal,
    lineDiscountTotal,
    headerDiscount,
    taxTotal,
    additionalFees,
    netTotal,
    paidAmount,
    remainingAmount,
    totalCogs,
    grossProfit,
    profitMarginPercent,
  };
}

export interface CommercialJournalAccountMap {
  inventoryAcc: { id: string; code: string; name: string };
  apAcc: { id: string; code: string; name: string };
  grniAcc: { id: string; code: string; name: string };
  arAcc: { id: string; code: string; name: string };
  cashAcc: { id: string; code: string; name: string };
  salesAcc: { id: string; code: string; name: string };
  salesReturnAcc: { id: string; code: string; name: string };
  cogsAcc: { id: string; code: string; name: string };
  varianceAcc: { id: string; code: string; name: string };
}

function buildJeLine(params: {
  account: { id: string; code: string; name: string };
  currencyCode: string;
  exchangeRate: number;
  debit?: number;
  credit?: number;
  description: string;
  partyType?: JournalEntryLine['partyType'];
  partyId?: string;
  partyName?: string;
}): JournalEntryLine {
  return {
    id: generateUuid(),
    accountId: params.account.id,
    accountCode: params.account.code,
    accountName: params.account.name,
    partyType: params.partyType || 'none',
    partyId: params.partyId,
    partyName: params.partyName,
    currencyCode: params.currencyCode,
    exchangeRate: params.exchangeRate,
    debit: roundMoney(params.debit || 0),
    credit: roundMoney(params.credit || 0),
    description: params.description,
  };
}

export function computeGoodsReceiptPostingEntry(params: {
  receipt: GoodsReceipt;
  accounts: CommercialJournalAccountMap;
  createdBy: string;
}): JournalEntry | null {
  const { receipt, accounts, createdBy } = params;
  const amount = roundMoney(receipt.totalAmount);
  if (amount <= 0) return null;
  const rate = Number(receipt.exchangeRate) || 1;
  const lines: JournalEntryLine[] = [
    buildJeLine({
      account: accounts.inventoryAcc,
      currencyCode: receipt.currencyCode,
      exchangeRate: rate,
      debit: amount,
      description: `استلام مخزني بضاعة تجارية #${receipt.receiptNo} - ${receipt.warehouseName}`,
    }),
    buildJeLine({
      account: accounts.grniAcc,
      currencyCode: receipt.currencyCode,
      exchangeRate: rate,
      credit: amount,
      partyType: 'supplier',
      partyId: receipt.supplierId,
      partyName: receipt.supplierName,
      description: `بضاعة مستلمة غير مفوترة (GRNI) #${receipt.receiptNo} - ${receipt.supplierName}`,
    }),
  ];
  return {
    id: generateUuid(),
    orgId: receipt.orgId,
    branchId: receipt.branchId,
    entryNo: `GRN-${receipt.receiptNo}`,
    date: receipt.date,
    type: 'daily',
    currencyCode: receipt.currencyCode,
    exchangeRate: rate,
    reference: receipt.receiptNo,
    sourceType: 'purchase_receipt',
    sourceId: receipt.id,
    description: `قيد استلام مخزني #${receipt.receiptNo} من المورد ${receipt.supplierName}`,
    isPosted: true,
    status: 'posted',
    createdBy,
    lines,
  };
}

export function computePurchaseInvoicePostingEntry(params: {
  invoice: PurchaseInvoice;
  accounts: CommercialJournalAccountMap;
  hasLinkedPostedGrn: boolean;
  createdBy: string;
}): JournalEntry | null {
  const { invoice, accounts, hasLinkedPostedGrn, createdBy } = params;
  const netTotal = roundMoney(invoice.netTotal);
  if (netTotal <= 0) return null;
  const rate = Number(invoice.exchangeRate) || 1;
  const goodsNet = roundMoney(Math.max(0, netTotal - (Number(invoice.additionalExpensesTotal) || 0)));
  const extraExpenses = roundMoney(Math.max(0, Number(invoice.additionalExpensesTotal) || 0));
  const paidCash =
    invoice.paymentType === 'نقد'
      ? netTotal
      : invoice.paymentType === 'مختلط'
        ? Math.min(netTotal, roundMoney(Number(invoice.paidAmount) || 0))
        : 0;
  const creditAp = roundMoney(Math.max(0, netTotal - paidCash));

  const lines: JournalEntryLine[] = [];

  if (hasLinkedPostedGrn && goodsNet > 0) {
    lines.push(
      buildJeLine({
        account: accounts.grniAcc,
        currencyCode: invoice.currencyCode,
        exchangeRate: rate,
        debit: goodsNet,
        partyType: 'supplier',
        partyId: invoice.supplierId,
        partyName: invoice.supplierName,
        description: `إقفال وسيط الاستلام GRNI لفاتورة شراء #${invoice.invoiceNo}`,
      })
    );
    if (extraExpenses > 0) {
      lines.push(
        buildJeLine({
          account: accounts.inventoryAcc,
          currencyCode: invoice.currencyCode,
          exchangeRate: rate,
          debit: extraExpenses,
          description: `رسملة مصاريف الشراء الإضافية على المخزون - فاتورة #${invoice.invoiceNo}`,
        })
      );
    }
  } else {
    lines.push(
      buildJeLine({
        account: accounts.inventoryAcc,
        currencyCode: invoice.currencyCode,
        exchangeRate: rate,
        debit: netTotal,
        description: `إثبات مخزون المشتريات التجارية (شامل التكلفة الإضافية) - فاتورة #${invoice.invoiceNo}`,
      })
    );
  }

  if (paidCash > 0) {
    lines.push(
      buildJeLine({
        account: accounts.cashAcc,
        currencyCode: invoice.currencyCode,
        exchangeRate: rate,
        credit: paidCash,
        partyType: 'cashbox',
        partyId: invoice.cashboxId,
        description: `سداد نقدي لفاتورة شراء #${invoice.invoiceNo} - ${invoice.supplierName}`,
      })
    );
  }
  if (creditAp > 0) {
    lines.push(
      buildJeLine({
        account: accounts.apAcc,
        currencyCode: invoice.currencyCode,
        exchangeRate: rate,
        credit: creditAp,
        partyType: 'supplier',
        partyId: invoice.supplierId,
        partyName: invoice.supplierName,
        description: `استحقاق ذمم مورد تجاري - فاتورة #${invoice.invoiceNo} (${invoice.supplierName})`,
      })
    );
  }

  return {
    id: generateUuid(),
    orgId: invoice.orgId,
    branchId: invoice.branchId,
    entryNo: `PI-${invoice.invoiceNo}`,
    date: invoice.date,
    type: 'daily',
    currencyCode: invoice.currencyCode,
    exchangeRate: rate,
    reference: invoice.invoiceNo,
    sourceType: 'purchase_invoice',
    sourceId: invoice.id,
    description: `قيد فاتورة المشتريات التجارية #${invoice.invoiceNo} - ${invoice.supplierName}`,
    isPosted: true,
    status: 'posted',
    createdBy,
    lines,
  };
}

export function computePurchaseReturnPostingEntry(params: {
  ret: PurchaseReturn;
  accounts: CommercialJournalAccountMap;
  createdBy: string;
}): JournalEntry | null {
  const { ret, accounts, createdBy } = params;
  const netTotal = roundMoney(ret.netTotal);
  if (netTotal <= 0) return null;
  const rate = Number(ret.exchangeRate) || 1;
  const isCash = ret.settlementMode === 'cash_refund';
  const lines: JournalEntryLine[] = [
    buildJeLine({
      account: isCash ? accounts.cashAcc : accounts.apAcc,
      currencyCode: ret.currencyCode,
      exchangeRate: rate,
      debit: netTotal,
      partyType: isCash ? 'cashbox' : 'supplier',
      partyId: isCash ? ret.cashboxId : ret.supplierId,
      partyName: isCash ? undefined : ret.supplierName,
      description: `${isCash ? 'استرداد نقدي' : 'تخفيض ذمم المورد'} بموجب مرتجع شراء #${ret.returnNo}`,
    }),
    buildJeLine({
      account: accounts.inventoryAcc,
      currencyCode: ret.currencyCode,
      exchangeRate: rate,
      credit: netTotal,
      description: `صرف مخزني لمرتجع مشتريات #${ret.returnNo} - ${ret.warehouseName}`,
    }),
  ];
  return {
    id: generateUuid(),
    orgId: ret.orgId,
    branchId: ret.branchId,
    entryNo: `PR-${ret.returnNo}`,
    date: ret.date,
    type: 'daily',
    currencyCode: ret.currencyCode,
    exchangeRate: rate,
    reference: ret.returnNo,
    sourceType: 'purchase_return',
    sourceId: ret.id,
    description: `قيد مرتجع المشتريات #${ret.returnNo} - ${ret.supplierName}`,
    isPosted: true,
    status: 'posted',
    createdBy,
    lines,
  };
}

export function computeSupplierNotePostingEntry(params: {
  note: SupplierNote;
  accounts: CommercialJournalAccountMap;
  counterAccount: { id: string; code: string; name: string };
  createdBy: string;
}): JournalEntry | null {
  const { note, accounts, counterAccount, createdBy } = params;
  const amount = roundMoney(note.amount);
  if (amount <= 0) return null;
  const rate = Number(note.exchangeRate) || 1;
  const isDebitNote = note.noteType === 'debit';
  const lines: JournalEntryLine[] = [
    buildJeLine({
      account: accounts.apAcc,
      currencyCode: note.currencyCode,
      exchangeRate: rate,
      debit: isDebitNote ? amount : 0,
      credit: isDebitNote ? 0 : amount,
      partyType: 'supplier',
      partyId: note.supplierId,
      partyName: note.supplierName,
      description: `${isDebitNote ? 'إشعار مدين (خصم على المورد)' : 'إشعار دائن (إضافة للمورد)'} #${note.noteNo}`,
    }),
    buildJeLine({
      account: counterAccount,
      currencyCode: note.currencyCode,
      exchangeRate: rate,
      debit: isDebitNote ? 0 : amount,
      credit: isDebitNote ? amount : 0,
      description: `الحساب المقابل لإشعار المورد #${note.noteNo} - ${note.reason}`,
    }),
  ];
  return {
    id: generateUuid(),
    orgId: note.orgId,
    branchId: note.branchId,
    entryNo: `SN-${note.noteNo}`,
    date: note.date,
    type: 'daily',
    currencyCode: note.currencyCode,
    exchangeRate: rate,
    reference: note.noteNo,
    sourceType: 'supplier_note',
    sourceId: note.id,
    description: `قيد إشعار مورد #${note.noteNo} - ${note.supplierName}`,
    isPosted: true,
    status: 'posted',
    createdBy,
    lines,
  };
}

export function computeSalesDeliveryPostingEntry(params: {
  delivery: SalesDelivery;
  accounts: CommercialJournalAccountMap;
  createdBy: string;
}): JournalEntry | null {
  const { delivery, accounts, createdBy } = params;
  const totalCogs = roundMoney(delivery.totalCogs);
  if (totalCogs <= 0) return null;
  const rate = Number(delivery.exchangeRate) || 1;
  return {
    id: generateUuid(),
    orgId: delivery.orgId,
    branchId: delivery.branchId,
    entryNo: `SD-${delivery.deliveryNo}`,
    date: delivery.date,
    type: 'daily',
    currencyCode: delivery.currencyCode,
    exchangeRate: rate,
    reference: delivery.deliveryNo,
    sourceType: 'sales_delivery',
    sourceId: delivery.id,
    description: `قيد تكلفة تسليم بضاعة تجارية #${delivery.deliveryNo} - ${delivery.customerName}`,
    isPosted: true,
    status: 'posted',
    createdBy,
    lines: [
      buildJeLine({
        account: accounts.cogsAcc,
        currencyCode: delivery.currencyCode,
        exchangeRate: rate,
        debit: totalCogs,
        description: `إثبات تكلفة البضاعة المباعة لسند التسليم #${delivery.deliveryNo}`,
      }),
      buildJeLine({
        account: accounts.inventoryAcc,
        currencyCode: delivery.currencyCode,
        exchangeRate: rate,
        credit: totalCogs,
        description: `صرف مخزون تجاري لسند التسليم #${delivery.deliveryNo}`,
      }),
    ],
  };
}

export function computeCommercialSalesPostingEntry(params: {
  invoice: CommercialSalesInvoice;
  accounts: CommercialJournalAccountMap;
  includeCogsLines: boolean;
  createdBy: string;
}): JournalEntry | null {
  const { invoice, accounts, includeCogsLines, createdBy } = params;
  const netTotal = roundMoney(invoice.netTotal);
  const totalCogs = roundMoney(invoice.totalCogs);
  if (netTotal <= 0 && (!includeCogsLines || totalCogs <= 0)) return null;
  const rate = Number(invoice.exchangeRate) || 1;

  const paidCash =
    invoice.paymentType === 'نقد'
      ? netTotal
      : invoice.paymentType === 'مختلط'
        ? Math.min(netTotal, roundMoney(Number(invoice.paidAmount) || 0))
        : 0;
  const creditAr = roundMoney(Math.max(0, netTotal - paidCash));

  const lines: JournalEntryLine[] = [];
  if (paidCash > 0) {
    lines.push(
      buildJeLine({
        account: accounts.cashAcc,
        currencyCode: invoice.currencyCode,
        exchangeRate: rate,
        debit: paidCash,
        partyType: 'cashbox',
        partyId: invoice.cashboxId,
        description: `تحصيل نقدي فاتورة مبيعات تجارية #${invoice.invoiceNo}`,
      })
    );
  }
  if (creditAr > 0) {
    lines.push(
      buildJeLine({
        account: accounts.arAcc,
        currencyCode: invoice.currencyCode,
        exchangeRate: rate,
        debit: creditAr,
        partyType: 'customer',
        partyId: invoice.customerId,
        partyName: invoice.customerName,
        description: `ذمم عميل فاتورة مبيعات تجارية #${invoice.invoiceNo} - ${invoice.customerName}`,
      })
    );
  }
  if (netTotal > 0) {
    lines.push(
      buildJeLine({
        account: accounts.salesAcc,
        currencyCode: invoice.currencyCode,
        exchangeRate: rate,
        credit: netTotal,
        description: `إيراد المبيعات التجارية - فاتورة #${invoice.invoiceNo}`,
      })
    );
  }

  if (includeCogsLines && totalCogs > 0) {
    lines.push(
      buildJeLine({
        account: accounts.cogsAcc,
        currencyCode: invoice.currencyCode,
        exchangeRate: rate,
        debit: totalCogs,
        description: `تكلفة البضاعة المباعة - فاتورة #${invoice.invoiceNo}`,
      }),
      buildJeLine({
        account: accounts.inventoryAcc,
        currencyCode: invoice.currencyCode,
        exchangeRate: rate,
        credit: totalCogs,
        description: `صرف مخزني لمبيعات فاتورة #${invoice.invoiceNo}`,
      })
    );
  }

  return {
    id: generateUuid(),
    orgId: invoice.orgId,
    branchId: invoice.branchId,
    entryNo: `CS-${invoice.invoiceNo}`,
    date: invoice.date,
    type: 'daily',
    currencyCode: invoice.currencyCode,
    exchangeRate: rate,
    reference: invoice.invoiceNo,
    sourceType: 'commercial_sales',
    sourceId: invoice.id,
    description: `قيد فاتورة المبيعات التجارية #${invoice.invoiceNo} - ${invoice.customerName}`,
    isPosted: true,
    status: 'posted',
    createdBy,
    lines,
  };
}

export function computeSalesReturnPostingEntry(params: {
  ret: SalesReturn;
  accounts: CommercialJournalAccountMap;
  saleableRestoredCost: number;
  damagedLossCost: number;
  createdBy: string;
}): JournalEntry | null {
  const { ret, accounts, saleableRestoredCost, damagedLossCost, createdBy } = params;
  const netTotal = roundMoney(ret.netTotal);
  const saleableCost = roundMoney(Math.max(0, saleableRestoredCost));
  const damagedCost = roundMoney(Math.max(0, damagedLossCost));
  const totalCost = roundMoney(saleableCost + damagedCost);
  if (netTotal <= 0 && totalCost <= 0) return null;

  const rate = Number(ret.exchangeRate) || 1;
  const isCash = ret.refundMode === 'cash_refund';
  const lines: JournalEntryLine[] = [];

  if (netTotal > 0) {
    lines.push(
      buildJeLine({
        account: accounts.salesReturnAcc,
        currencyCode: ret.currencyCode,
        exchangeRate: rate,
        debit: netTotal,
        description: `مردودات ومسموحات المبيعات التجارية #${ret.returnNo}`,
      }),
      buildJeLine({
        account: isCash ? accounts.cashAcc : accounts.arAcc,
        currencyCode: ret.currencyCode,
        exchangeRate: rate,
        credit: netTotal,
        partyType: isCash ? 'cashbox' : 'customer',
        partyId: isCash ? ret.cashboxId : ret.customerId,
        partyName: isCash ? undefined : ret.customerName,
        description: `${isCash ? 'رد نقدي للعميل' : 'تخفيض مديونية العميل'} بمرتجع مبيعات #${ret.returnNo}`,
      })
    );
  }

  if (saleableCost > 0) {
    lines.push(
      buildJeLine({
        account: accounts.inventoryAcc,
        currencyCode: ret.currencyCode,
        exchangeRate: rate,
        debit: saleableCost,
        description: `استرجاع بضاعة صالحة للمخزون - مرتجع #${ret.returnNo}`,
      })
    );
  }
  if (damagedCost > 0) {
    lines.push(
      buildJeLine({
        account: accounts.varianceAcc,
        currencyCode: ret.currencyCode,
        exchangeRate: rate,
        debit: damagedCost,
        description: `خسارة بضاعة مرتجعة تالفة - مرتجع #${ret.returnNo}`,
      })
    );
  }
  if (totalCost > 0) {
    lines.push(
      buildJeLine({
        account: accounts.cogsAcc,
        currencyCode: ret.currencyCode,
        exchangeRate: rate,
        credit: totalCost,
        description: `عكس تكلفة البضاعة المباعة للمرتجع #${ret.returnNo}`,
      })
    );
  }

  return {
    id: generateUuid(),
    orgId: ret.orgId,
    branchId: ret.branchId,
    entryNo: `SR-${ret.returnNo}`,
    date: ret.date,
    type: 'daily',
    currencyCode: ret.currencyCode,
    exchangeRate: rate,
    reference: ret.returnNo,
    sourceType: 'sales_return',
    sourceId: ret.id,
    description: `قيد مرتجع المبيعات التجارية #${ret.returnNo} - ${ret.customerName}`,
    isPosted: true,
    status: 'posted',
    createdBy,
    lines,
  };
}

export function computeStockVariancePostingEntry(params: {
  sourceType: 'inventory_count' | 'inventory_adjustment';
  sourceId: string;
  docNo: string;
  date: string;
  orgId: string;
  branchId?: string;
  currencyCode: string;
  netSurplusValue: number;
  netShortageValue: number;
  description: string;
  accounts: Pick<CommercialJournalAccountMap, 'inventoryAcc' | 'varianceAcc'>;
  createdBy: string;
}): JournalEntry | null {
  const surplus = roundMoney(Math.max(0, params.netSurplusValue));
  const shortage = roundMoney(Math.max(0, params.netShortageValue));
  const net = roundMoney(surplus - shortage);
  if (net === 0) return null;

  const lines: JournalEntryLine[] =
    net > 0
      ? [
          buildJeLine({
            account: params.accounts.inventoryAcc,
            currencyCode: params.currencyCode,
            exchangeRate: 1,
            debit: net,
            description: `زيادة جردية/تسوية مخزنية #${params.docNo}`,
          }),
          buildJeLine({
            account: params.accounts.varianceAcc,
            currencyCode: params.currencyCode,
            exchangeRate: 1,
            credit: net,
            description: `تسوية فائض جرد/مخزون #${params.docNo}`,
          }),
        ]
      : [
          buildJeLine({
            account: params.accounts.varianceAcc,
            currencyCode: params.currencyCode,
            exchangeRate: 1,
            debit: Math.abs(net),
            description: `عجز أو تلف مخزني #${params.docNo}`,
          }),
          buildJeLine({
            account: params.accounts.inventoryAcc,
            currencyCode: params.currencyCode,
            exchangeRate: 1,
            credit: Math.abs(net),
            description: `تنزيل المخزون بقيمة العجز/التلف #${params.docNo}`,
          }),
        ];

  return {
    id: generateUuid(),
    orgId: params.orgId,
    branchId: params.branchId,
    entryNo: `INV-${params.docNo}`,
    date: params.date,
    type: 'adjustment',
    currencyCode: params.currencyCode,
    exchangeRate: 1,
    reference: params.docNo,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    description: params.description,
    isPosted: true,
    status: 'posted',
    createdBy: params.createdBy,
    lines,
  };
}

export function computeOwnershipConversionPostingEntry(params: {
  conversion: OwnershipConversion;
  inventoryAcc: { id: string; code: string; name: string };
  settlementAcc: { id: string; code: string; name: string };
  createdBy: string;
}): JournalEntry | null {
  const { conversion, inventoryAcc, settlementAcc, createdBy } = params;
  const amount = roundMoney(conversion.totalAmount);
  if (amount <= 0) return null;
  const rate = Number(conversion.exchangeRate) || 1;
  const isCash = conversion.paymentMode === 'cash';

  return {
    id: generateUuid(),
    orgId: conversion.orgId,
    branchId: conversion.branchId,
    entryNo: `CONV-${conversion.conversionNo}`,
    date: conversion.date,
    type: 'daily',
    currencyCode: conversion.currencyCode,
    exchangeRate: rate,
    reference: conversion.conversionNo,
    sourceType: 'ownership_conversion',
    sourceId: conversion.id,
    description: `قيد شراء وتحويل ملكية أمانة إلى مخزون الوكالة #${conversion.conversionNo} - ${conversion.farmerName}`,
    isPosted: true,
    status: 'posted',
    createdBy,
    lines: [
      buildJeLine({
        account: inventoryAcc,
        currencyCode: conversion.currencyCode,
        exchangeRate: rate,
        debit: amount,
        description: `إثبات تملك البضاعة (${conversion.itemName}) - تحويل #${conversion.conversionNo}`,
      }),
      buildJeLine({
        account: settlementAcc,
        currencyCode: conversion.currencyCode,
        exchangeRate: rate,
        credit: amount,
        partyType: isCash ? 'cashbox' : 'supplier',
        partyId: isCash ? conversion.cashboxId : conversion.farmerId,
        partyName: isCash ? undefined : conversion.farmerName,
        description: `${isCash ? 'سداد نقدي' : 'قيد استحقاق'} للمزارع ${conversion.farmerName} عن شراء البضاعة`,
      }),
    ],
  };
}

export interface InventoryGlReconciliationResult {
  ownedStockTotalValue: number;
  consignmentStockCount: number;
  consignmentAssumedValuation: number;
  glInventoryBalance: number;
  variance: number;
  isMatched: boolean;
  inventoryAccountIds: string[];
  breakdownByWarehouse: {
    warehouseId: string;
    warehouseName: string;
    ownedQty: number;
    ownedValue: number;
    consignmentQty: number;
  }[];
}

export function computeInventoryGlReconciliation(params: {
  stockPositions: WarehouseStockPosition[];
  chartAccounts: ChartAccount[];
  journalEntries: JournalEntry[];
  targetInventoryAccountIds?: string[];
}): InventoryGlReconciliationResult {
  const { stockPositions, chartAccounts, journalEntries, targetInventoryAccountIds } = params;

  const commercial1106Ids = chartAccounts
    .filter((a) => !a.deletedAt && !a.isGroup && a.code === '1106')
    .map((a) => a.id);

  const targetIds = new Set<string>(
    targetInventoryAccountIds && targetInventoryAccountIds.length > 0
      ? targetInventoryAccountIds
      : commercial1106Ids.length > 0
        ? commercial1106Ids
        : chartAccounts
            .filter((a) => !a.deletedAt && !a.isGroup && a.linkedEntity === 'inventory')
            .map((a) => a.id)
  );

  // Sum GL balance on target commercial inventory accounts (normally debit-nature asset)
  let glInventoryBalance = 0;
  for (const acc of chartAccounts) {
    if (!acc.deletedAt && targetIds.has(acc.id)) {
      glInventoryBalance = roundMoney(glInventoryBalance + (Number(acc.openingBalance) || 0));
    }
  }
  for (const je of journalEntries) {
    if (je.deletedAt || !je.isPosted || je.status !== 'posted') continue;
    for (const line of je.lines || []) {
      if (targetIds.has(line.accountId)) {
        const rate = Number(line.exchangeRate) || 1;
        glInventoryBalance = roundMoney(
          glInventoryBalance + ((Number(line.debit) || 0) - (Number(line.credit) || 0)) * rate
        );
      }
    }
  }

  let ownedStockTotalValue = 0;
  let consignmentStockCount = 0;
  const whMap = new Map<
    string,
    { warehouseId: string; warehouseName: string; ownedQty: number; ownedValue: number; consignmentQty: number }
  >();

  for (const pos of stockPositions) {
    const row = whMap.get(pos.warehouseId) || {
      warehouseId: pos.warehouseId,
      warehouseName: pos.warehouseName,
      ownedQty: 0,
      ownedValue: 0,
      consignmentQty: 0,
    };
    if (pos.ownership === 'agency_owned') {
      ownedStockTotalValue = roundMoney(ownedStockTotalValue + pos.totalStockValue);
      row.ownedQty = roundDecimal(row.ownedQty + pos.physicalAvailableQty, 4);
      row.ownedValue = roundMoney(row.ownedValue + pos.totalStockValue);
    } else {
      consignmentStockCount = roundDecimal(consignmentStockCount + pos.totalPhysicalQty, 4);
      row.consignmentQty = roundDecimal(row.consignmentQty + pos.totalPhysicalQty, 4);
    }
    whMap.set(pos.warehouseId, row);
  }

  const variance = roundMoney(ownedStockTotalValue - glInventoryBalance);
  return {
    ownedStockTotalValue,
    consignmentStockCount,
    consignmentAssumedValuation: 0,
    glInventoryBalance,
    variance,
    isMatched: Math.abs(variance) <= 0.05,
    inventoryAccountIds: Array.from(targetIds),
    breakdownByWarehouse: Array.from(whMap.values()),
  };
}
