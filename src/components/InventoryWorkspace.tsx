import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Boxes, Plus, Search, X } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { ORG_ID, WAREHOUSES } from '../data/seedData';
import { saveInventoryMovement } from '../services/erpService';
import { InventoryMovement, InventoryMovementType, StockOwnership } from '../types/accounting';
import { formatDateSlash, formatNum, generateId, generateUniqueDocCode } from '../utils/format';
import { canViewInventoryCosts } from '../utils/rbac';
import { PaginationControls, usePagination } from './PaginationControls';
import { SearchableSelect } from './SearchableSelect';

const MOVEMENT_TYPE_LABELS: Record<InventoryMovementType, string> = {
  receive: 'استلام / توريد',
  issue: 'صرف / بيع',
  transfer: 'تحويل مخزني',
  stocktake: 'جرد فعلي',
  adjustment: 'تسوية مخزنية',
  damage: 'تلف',
  loss: 'فاقد',
  return: 'مرتجع',
  conversion: 'تحويل ملكية',
};

export const InventoryWorkspace: React.FC = () => {
  const {
    inventoryMovements,
    warehouseStockPositions,
    warehouses,
    produceItems,
    measureUnits,
    farmers,
    userProfile,
    activeOrgId,
    setActiveTab,
    saveWithOfflineFallback,
    can,
    notify,
  } = useErp();

  const showCosts = canViewInventoryCosts(userProfile ?? undefined);

  const [tab, setTab] = useState<'balances' | 'movements'>('balances');
  const [ownershipFilter, setOwnershipFilter] = useState<'all' | StockOwnership>('all');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);

  const [form, setForm] = useState<{
    type: InventoryMovementType;
    adjustmentDirection: 'in' | 'out';
    ownership: StockOwnership;
    warehouse: string;
    targetWarehouse: string;
    batchNo: string;
    item: string;
    unit: string;
    qty: number;
    unitCost: number;
    farmerId: string;
    notes: string;
  }>({
    type: 'receive',
    adjustmentDirection: 'in',
    ownership: 'agency_owned',
    warehouse: WAREHOUSES[0],
    targetWarehouse: WAREHOUSES[1],
    batchNo: `B-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
    item: produceItems[0]?.name || 'بطاط',
    unit: measureUnits[0]?.name || 'سلة',
    qty: 10,
    unitCost: produceItems[0]?.defaultPrice || 6000,
    farmerId: '',
    notes: '',
  });

  const stockBalances = useMemo(() => {
    const q = search.trim().toLowerCase();
    return warehouseStockPositions.filter((pos) => {
      if (ownershipFilter !== 'all' && pos.ownership !== ownershipFilter) return false;
      if (!q) return true;
      return (
        pos.itemName.toLowerCase().includes(q) ||
        pos.batchNo.toLowerCase().includes(q) ||
        pos.warehouseName.toLowerCase().includes(q)
      );
    });
  }, [warehouseStockPositions, ownershipFilter, search]);

  const filteredMovements = useMemo(() => {
    return inventoryMovements.filter((m) => {
      if (ownershipFilter !== 'all' && m.ownership !== ownershipFilter) return false;
      if (!search.trim()) return true;
      const q = search.trim().toLowerCase();
      return (
        m.movementNo.toLowerCase().includes(q) ||
        m.item.toLowerCase().includes(q) ||
        m.batchNo.toLowerCase().includes(q) ||
        (m.farmerName || '').toLowerCase().includes(q)
      );
    });
  }, [inventoryMovements, ownershipFilter, search]);

  const balancesPagination = usePagination(stockBalances, 25);
  const movementsPagination = usePagination(filteredMovements, 25);

  const openMovementModal = () => {
    const firstItem = produceItems[0];
    setForm({
      type: 'receive',
      adjustmentDirection: 'in',
      ownership: 'agency_owned',
      warehouse: WAREHOUSES[0],
      targetWarehouse: WAREHOUSES[1] || WAREHOUSES[0],
      batchNo: `B-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
      item: firstItem?.name || '',
      unit: firstItem?.defaultUnit || measureUnits[0]?.name || '',
      qty: 10,
      unitCost: firstItem?.defaultPrice || 0,
      farmerId: '',
      notes: '',
    });
    setModalOpen(true);
  };

  const handleSaveMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.item.trim()) {
      notify('error', 'يجب تحديد الصنف للحركة المخزنية.');
      return;
    }
    if (!form.unit.trim()) {
      notify('error', 'يجب تحديد الوحدة الصنفية للحركة المخزنية.');
      return;
    }
    if (form.qty <= 0) {
      notify('error', 'الكمية يجب أن تكون أكبر من صفر.');
      return;
    }
    if (form.type === 'transfer' && form.warehouse === form.targetWarehouse) {
      notify('error', 'يجب اختيار مخزن مستلم مختلف عن المخزن المصدر.');
      return;
    }
    const farmer = farmers.find((f) => f.id === form.farmerId);
    const isInbound = form.type === 'receive' || form.type === 'return';
    const isOutbound = form.type === 'issue' || form.type === 'damage' || form.type === 'loss';
    const tenantOrgId = activeOrgId || ORG_ID;

    try {
      if (form.type === 'transfer') {
        const trSuffix = generateUniqueDocCode('TR').slice(3);
        const outMov: InventoryMovement = {
          id: generateId('mov'),
          movementNo: `TR-OUT-${trSuffix}`,
          date: new Date().toISOString().slice(0, 10),
          type: 'transfer',
          ownership: form.ownership,
          warehouse: form.warehouse,
          targetWarehouse: form.targetWarehouse,
          batchNo: form.batchNo,
          item: form.item,
          unit: form.unit,
          qtyIn: 0,
          qtyOut: form.qty,
          unitCost: form.unitCost,
          farmerId: form.farmerId || undefined,
          farmerName: farmer?.name,
          sourceType: 'manual',
          notes: `تحويل مخزني إلى ${form.targetWarehouse}: ${form.notes}`,
          status: 'posted',
          orgId: tenantOrgId,
          createdBy: userProfile?.uid || '',
        };
        const inMov: InventoryMovement = {
          ...outMov,
          id: generateId('mov'),
          movementNo: `TR-IN-${trSuffix}`,
          warehouse: form.targetWarehouse,
          targetWarehouse: form.warehouse,
          qtyIn: form.qty,
          qtyOut: 0,
          notes: `استلام تحويل مخزني من ${form.warehouse}: ${form.notes}`,
        };
        const { savedOffline } = await saveWithOfflineFallback({
          onlineAction: async () => {
            await saveInventoryMovement(outMov);
            await saveInventoryMovement(inMov);
          },
          offlineDraft: {
            idempotencyKey: `inv_${outMov.id}`,
            orgId: tenantOrgId,
            entityType: 'inventory',
            title: `تحويل مخزني: ${outMov.item} (${outMov.qtyOut} ${outMov.unit})`,
            payload: [outMov, inMov],
            isNew: true,
            createdAt: new Date().toISOString(),
            syncStatus: 'pending',
          },
        });
        notify(
          savedOffline ? 'info' : 'success',
          savedOffline
            ? 'تم حفظ التحويل المخزني محلياً وسيتم مزامنته تلقائياً عند توفر الاتصال.'
            : 'تم تسجيل حركة المخزون وتحديث الأرصدة'
        );
      } else {
        const isAdjIn = (form.type === 'stocktake' || form.type === 'adjustment') && form.adjustmentDirection === 'in';
        const isAdjOut = (form.type === 'stocktake' || form.type === 'adjustment') && form.adjustmentDirection === 'out';
        const mov: InventoryMovement = {
          id: generateId('mov'),
          movementNo: generateUniqueDocCode('MOV'),
          date: new Date().toISOString().slice(0, 10),
          type: form.type,
          ownership: form.ownership,
          warehouse: form.warehouse,
          batchNo: form.batchNo,
          item: form.item,
          unit: form.unit,
          qtyIn: isInbound || isAdjIn ? form.qty : 0,
          qtyOut: isOutbound || isAdjOut ? form.qty : 0,
          unitCost: form.unitCost,
          farmerId: form.farmerId || undefined,
          farmerName: farmer?.name,
          sourceType: 'manual',
          notes: form.notes || MOVEMENT_TYPE_LABELS[form.type],
          status: 'posted',
          orgId: tenantOrgId,
          createdBy: userProfile?.uid || '',
        };
        const { savedOffline } = await saveWithOfflineFallback({
          onlineAction: () => saveInventoryMovement(mov),
          offlineDraft: {
            idempotencyKey: `inv_${mov.id}`,
            orgId: tenantOrgId,
            entityType: 'inventory',
            title: `${MOVEMENT_TYPE_LABELS[mov.type]}: ${mov.item} (${form.qty} ${mov.unit})`,
            payload: mov,
            isNew: true,
            createdAt: new Date().toISOString(),
            syncStatus: 'pending',
          },
        });
        notify(
          savedOffline ? 'info' : 'success',
          savedOffline
            ? 'تم حفظ حركة المخزون محلياً وسيتم مزامنتها تلقائياً عند توفر الاتصال.'
            : 'تم تسجيل حركة المخزون وتحديث الأرصدة'
        );
      }

      setModalOpen(false);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر تسجيل حركة المخزون');
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#192723] rounded-lg">
            <button
              type="button"
              onClick={() => setTab('balances')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                tab === 'balances' ? 'bg-paper text-slate-900 dark:text-[#e6ede9] shadow-sm' : 'text-slate-600 dark:text-[#a8bcb4]'
              }`}
            >
              أرصدة المخزون والدفعات
            </button>
            <button
              type="button"
              onClick={() => setTab('movements')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                tab === 'movements' ? 'bg-paper text-slate-900 dark:text-[#e6ede9] shadow-sm' : 'text-slate-600 dark:text-[#a8bcb4]'
              }`}
            >
              سجل الحركات المخزنية ({inventoryMovements.length})
            </button>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#192723] rounded-lg">
            {([
              ['all', 'كل المخزون'],
              ['consignment', 'أمانات المزارعين'],
              ['agency_owned', 'مملوك للوكالة'],
            ] as const).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setOwnershipFilter(val)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  ownershipFilter === val ? 'bg-paper text-slate-900 dark:text-[#e6ede9] shadow-sm' : 'text-slate-600 dark:text-[#a8bcb4]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 dark:text-[#738a82] absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث بالصنف أو الدفعة أو المخزن..."
              className="pr-9 pl-3 py-1.5 text-xs bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg w-56"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('warehouses')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer"
          >
            المستودعات والحجوزات
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('inventory-operations')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-teal-700/40 text-teal-800 dark:text-emerald-300 bg-teal-50/70 dark:bg-emerald-950/40 rounded-lg hover:bg-teal-100/70 cursor-pointer"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            التحويلات والجرد والتسويات
          </button>
          {can('create') && (
            <button
              type="button"
              onClick={openMovementModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              حركة مخزنية سريعة
            </button>
          )}
        </div>
      </div>

      {tab === 'balances' ? (
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <th className="px-3 py-3 font-semibold">المخزن</th>
                  <th className="px-3 py-3 font-semibold">الملكية</th>
                  <th className="px-3 py-3 font-semibold">الدفعة</th>
                  <th className="px-3 py-3 font-semibold">الصنف</th>
                  <th className="px-3 py-3 font-semibold text-left">الفعلي</th>
                  <th className="px-3 py-3 font-semibold text-left">المحجوز</th>
                  <th className="px-3 py-3 font-semibold text-left">المتاح للبيع</th>
                  <th className="px-3 py-3 font-semibold text-left">فحص / تالف</th>
                  {showCosts && <th className="px-3 py-3 font-semibold text-left">متوسط التكلفة</th>}
                  {showCosts && <th className="px-3 py-3 font-semibold text-left">القيمة الدفترية</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {balancesPagination.paginatedItems.map((row) => (
                  <tr key={row.key} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]">
                    <td className="px-3 py-2.5 font-medium text-slate-900 dark:text-[#e6ede9]">{row.warehouseName}</td>
                    <td className="px-3 py-2.5">
                      <span className={row.ownership === 'consignment' ? 'text-amber-700 dark:text-amber-300 font-medium' : 'text-teal-700 dark:text-emerald-400 font-medium'}>
                        {row.ownership === 'consignment' ? 'أمانة مزارع' : 'مملوك للوكالة'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-600 dark:text-[#a8bcb4]">{row.batchNo || '—'}</td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-[#e6ede9]">
                      {row.itemName} <span className="text-slate-400 dark:text-[#738a82] font-normal">({row.baseUnit})</span>
                    </td>
                    <td className="px-3 py-2.5 text-left text-slate-700 dark:text-[#c7d5cf]">{formatNum(row.physicalAvailableQty)}</td>
                    <td className="px-3 py-2.5 text-left text-amber-700 dark:text-amber-300">{formatNum(row.reservedQty)}</td>
                    <td className={`px-3 py-2.5 text-left font-bold ${row.availableToSellQty > 0 ? 'text-teal-700 dark:text-emerald-400' : 'text-slate-500 dark:text-[#8fa59d]'}`}>
                      {formatNum(row.availableToSellQty)}
                    </td>
                    <td className="px-3 py-2.5 text-left text-slate-500">
                      {formatNum(row.underInspectionQty)} / {formatNum(row.damagedQty)}
                    </td>
                    {showCosts && (
                      <td className="px-3 py-2.5 text-left text-slate-700 dark:text-[#c7d5cf]">
                        {row.ownership === 'consignment' ? '0' : formatNum(row.avgUnitCost)}
                      </td>
                    )}
                    {showCosts && (
                      <td className="px-3 py-2.5 text-left font-bold text-slate-900 dark:text-[#e6ede9]">
                        {row.ownership === 'consignment' ? '0 (أمانة)' : formatNum(row.totalStockValue)}
                      </td>
                    )}
                  </tr>
                ))}
                {stockBalances.length === 0 && (
                  <tr>
                    <td colSpan={showCosts ? 10 : 8} className="px-4 py-10 text-center text-slate-400 dark:text-[#738a82]">
                      لا توجد أرصدة مطابقة للتصفية الحالية
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <PaginationControls
            page={balancesPagination.page}
            pageSize={balancesPagination.pageSize}
            totalItems={balancesPagination.totalItems}
            totalPages={balancesPagination.totalPages}
            onPageChange={balancesPagination.setPage}
            onPageSizeChange={balancesPagination.setPageSize}
          />
        </div>
      ) : (
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <th className="px-3 py-3 font-semibold">رقم الحركة</th>
                  <th className="px-3 py-3 font-semibold">التاريخ</th>
                  <th className="px-3 py-3 font-semibold">النوع</th>
                  <th className="px-3 py-3 font-semibold">المصدر</th>
                  <th className="px-3 py-3 font-semibold">المخزن</th>
                  <th className="px-3 py-3 font-semibold">الدفعة / الصنف</th>
                  <th className="px-3 py-3 font-semibold text-left">وارد</th>
                  <th className="px-3 py-3 font-semibold text-left">منصرف</th>
                  <th className="px-3 py-3 font-semibold">البيان</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {movementsPagination.paginatedItems.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]">
                    <td className="px-3 py-2.5 font-mono font-semibold text-slate-900 dark:text-[#e6ede9]">{m.movementNo}</td>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">{formatDateSlash(m.date)}</td>
                    <td className="px-3 py-2.5 font-medium text-slate-800 dark:text-[#dce5e0]">{MOVEMENT_TYPE_LABELS[m.type]}</td>
                    <td className="px-3 py-2.5 font-mono text-slate-600 dark:text-[#a8bcb4]">{m.sourceRef || m.sourceType}</td>
                    <td className="px-3 py-2.5 text-slate-700 dark:text-[#c7d5cf]">{m.warehouse}</td>
                    <td className="px-3 py-2.5 text-slate-800 dark:text-[#dce5e0]">
                      {m.item} <span className="text-slate-500 dark:text-[#8fa59d] font-normal">({m.unit || '—'})</span>{' '}
                      <span className="text-slate-400 dark:text-[#738a82] font-mono">· {m.batchNo}</span>
                    </td>
                    <td className="px-3 py-2.5 text-left text-emerald-700 dark:text-emerald-400 font-semibold">
                      {m.qtyIn > 0 ? formatNum(m.qtyIn) : '-'}
                    </td>
                    <td className="px-3 py-2.5 text-left text-rose-700 dark:text-rose-400 font-semibold">
                      {m.qtyOut > 0 ? formatNum(m.qtyOut) : '-'}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">{m.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationControls
            page={movementsPagination.page}
            pageSize={movementsPagination.pageSize}
            totalItems={movementsPagination.totalItems}
            totalPages={movementsPagination.totalPages}
            onPageChange={movementsPagination.setPage}
            onPageSizeChange={movementsPagination.setPageSize}
          />
        </div>
      )}

      {/* New Movement Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleSaveMovement} className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-xl w-full p-6 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <div className="flex items-center gap-2">
                {form.type === 'transfer' ? <ArrowLeftRight className="w-4 h-4 text-teal-700 dark:text-emerald-400" /> : <Boxes className="w-4 h-4 text-teal-700 dark:text-emerald-400" />}
                <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">تسجيل حركة مخزنية</h3>
              </div>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 dark:text-[#738a82] hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">نوع الحركة</label>
                <SearchableSelect
                  value={form.type}
                  onChange={(val) => setForm({ ...form, type: val as InventoryMovementType })}
                  ariaLabel="نوع الحركة"
                  options={Object.entries(MOVEMENT_TYPE_LABELS).map(([k, v]) => ({ value: k, label: v }))}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">تصنيف الملكية</label>
                <SearchableSelect
                  value={form.ownership}
                  onChange={(val) => setForm({ ...form, ownership: val as StockOwnership })}
                  ariaLabel="تصنيف الملكية"
                  options={[
                    { value: 'consignment', label: 'مخزون أمانات المزارعين' },
                    { value: 'agency_owned', label: 'مخزون مملوك للوكالة' },
                  ]}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المخزن</label>
                <SearchableSelect
                  value={form.warehouse}
                  onChange={(val) => setForm({ ...form, warehouse: val })}
                  ariaLabel="المخزن"
                  options={WAREHOUSES.map((w) => ({ value: w, label: w }))}
                />
              </div>
              {form.type === 'transfer' && (
                <div>
                  <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المخزن المستلم</label>
                  <SearchableSelect
                    value={form.targetWarehouse}
                    onChange={(val) => setForm({ ...form, targetWarehouse: val })}
                    ariaLabel="المخزن المستلم"
                    options={WAREHOUSES.map((w) => ({ value: w, label: w }))}
                  />
                </div>
              )}
              {(form.type === 'stocktake' || form.type === 'adjustment') && (
                <div>
                  <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">اتجاه التسوية / الجرد</label>
                  <SearchableSelect
                    value={form.adjustmentDirection}
                    onChange={(val) => setForm({ ...form, adjustmentDirection: val as 'in' | 'out' })}
                    ariaLabel="اتجاه التسوية / الجرد"
                    options={[
                      { value: 'in', label: 'زيادة رصيد (وارد +)' },
                      { value: 'out', label: 'عجز / خصم رصيد (منصرف -)' },
                    ]}
                  />
                </div>
              )}
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الصنف <span className="text-rose-600">*</span></label>
                <SearchableSelect
                  value={form.item}
                  onChange={(val) => {
                    const matched = produceItems.find((p) => p.name === val);
                    setForm((prev) => ({
                      ...prev,
                      item: val,
                      unit: matched?.defaultUnit || prev.unit || measureUnits[0]?.name || '',
                      unitCost: matched && matched.defaultPrice > 0 ? matched.defaultPrice : prev.unitCost,
                    }));
                  }}
                  ariaLabel="الصنف"
                  placeholder="اختر الصنف..."
                  options={[
                    ...produceItems.map((p) => ({
                      value: p.name,
                      label: p.name,
                      subLabel: `${p.category} · ${p.defaultUnit}`,
                      keywords: p.code,
                    })),
                    ...(form.item && !produceItems.some((p) => p.name === form.item)
                      ? [{ value: form.item, label: form.item }]
                      : []),
                  ]}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الوحدة الصنفية <span className="text-rose-600">*</span></label>
                <SearchableSelect
                  value={form.unit}
                  onChange={(val) => setForm({ ...form, unit: val })}
                  ariaLabel="الوحدة الصنفية"
                  placeholder="اختر الوحدة الصنفية..."
                  options={[
                    ...measureUnits.map((u) => ({
                      value: u.name,
                      label: u.symbol ? `${u.name} (${u.symbol})` : u.name,
                      subLabel: u.approxKg ? `${u.approxKg} كجم تقريباً` : undefined,
                      keywords: u.code,
                    })),
                    ...(form.unit && !measureUnits.some((u) => u.name === form.unit)
                      ? [{ value: form.unit, label: form.unit }]
                      : []),
                  ]}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">رقم الدفعة</label>
                <input
                  type="text"
                  required
                  value={form.batchNo}
                  onChange={(e) => setForm({ ...form, batchNo: e.target.value })}
                  className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الكمية ({form.unit})</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={form.qty}
                  onChange={(e) => setForm({ ...form, qty: Number(e.target.value) })}
                  className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">التكلفة التقديرية للوحدة</label>
                <input
                  type="number"
                  min={0}
                  value={form.unitCost}
                  onChange={(e) => setForm({ ...form, unitCost: Number(e.target.value) })}
                  className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums"
                />
              </div>
            </div>
            <div>
              <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الملاحظات</label>
              <input
                type="text"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg"
                placeholder="سبب التسوية أو التلف أو الملاحظة"
              />
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#263934]">
              <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg cursor-pointer">
                إلغاء
              </button>
              <button type="submit" className="px-4 py-2 font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer">
                تسجيل الحركة
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
