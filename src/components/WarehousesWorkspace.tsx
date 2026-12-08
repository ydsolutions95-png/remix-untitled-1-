import React, { useMemo, useState } from 'react';
import { Boxes, Edit3, Lock, MapPin, Plus, Search, Unlock, Warehouse as WarehouseIcon, X } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { ORG_ID } from '../data/seedData';
import {
  createStockReservation,
  generateNextSequenceNumber,
  releaseStockReservation,
  saveWarehouse,
  saveWarehouseLocation,
} from '../services/erpService';
import { LocationKind, Warehouse, WarehouseLocation, WarehouseType } from '../types/accounting';
import { formatDateSlash, formatNum, generateId } from '../utils/format';
import { canViewInventoryCosts } from '../utils/rbac';
import { PaginationControls, usePagination } from './PaginationControls';
import { SearchableSelect } from './SearchableSelect';

const WAREHOUSE_TYPE_LABELS: Record<WarehouseType, string> = {
  main: 'مستودع رئيسي',
  branch: 'مستودع فرع',
  cold_storage: 'ثلاجة تبريد',
  consignment_yard: 'ساحة أمانات المزارعين',
  commercial: 'مستودع تجاري',
  transit: 'مستودع بضاعة بالطريق',
};

const LOCATION_KIND_LABELS: Record<LocationKind, string> = {
  aisle: 'ممر (Aisle)',
  rack: 'رف رئيسي (Rack)',
  shelf: 'طبقة (Shelf)',
  bin: 'صندوق / خانة (Bin)',
  cold_room: 'غرفة تبريد',
  receiving_bay: 'رصيف استلام',
  damaged_bay: 'منطقة تالف',
};

export const WarehousesWorkspace: React.FC = () => {
  const {
    warehouses,
    warehouseLocations,
    stockReservations,
    warehouseStockPositions,
    produceItems,
    branches,
    activeOrgId,
    activeBranchId,
    userProfile,
    canDomain,
    notify,
  } = useErp();

  const [tab, setTab] = useState<'warehouses' | 'locations' | 'reservations'>('warehouses');
  const [search, setSearch] = useState('');
  const [selectedWarehouseFilter, setSelectedWarehouseFilter] = useState('');

  const [whModalOpen, setWhModalOpen] = useState(false);
  const [whForm, setWhForm] = useState<Warehouse>({
    id: '',
    orgId: activeOrgId || ORG_ID,
    code: '',
    name: '',
    warehouseType: 'main',
    address: '',
    managerName: '',
    phone: '',
    allowConsignment: true,
    allowCommercial: true,
    isDefault: false,
    isActive: true,
    notes: '',
    createdBy: userProfile?.uid || '',
  });
  const [isNewWh, setIsNewWh] = useState(true);

  const [locModalOpen, setLocModalOpen] = useState(false);
  const [locForm, setLocForm] = useState<WarehouseLocation>({
    id: '',
    orgId: activeOrgId || ORG_ID,
    warehouseId: '',
    warehouseName: '',
    code: '',
    name: '',
    kind: 'aisle',
    isQuarantine: false,
    isDamagedBay: false,
    isActive: true,
    notes: '',
    createdBy: userProfile?.uid || '',
  });
  const [isNewLoc, setIsNewLoc] = useState(true);

  const [resModalOpen, setResModalOpen] = useState(false);
  const [resForm, setResForm] = useState({
    warehouseId: '',
    productId: '',
    unit: '',
    qty: 1,
    batchNo: '',
    expiresAt: '',
    notes: '',
  });

  const canManageWarehouses = canDomain('warehouses.manage');
  const showCosts = canViewInventoryCosts(userProfile ?? undefined);

  const warehouseStatsMap = useMemo(() => {
    const map = new Map<
      string,
      { ownedQty: number; ownedValue: number; consignmentQty: number; reservedQty: number; locationCount: number }
    >();
    for (const pos of warehouseStockPositions) {
      const cur = map.get(pos.warehouseId) || {
        ownedQty: 0,
        ownedValue: 0,
        consignmentQty: 0,
        reservedQty: 0,
        locationCount: 0,
      };
      if (pos.ownership === 'agency_owned') {
        cur.ownedQty += pos.physicalAvailableQty;
        cur.ownedValue += pos.totalStockValue;
        cur.reservedQty += pos.reservedQty;
      } else {
        cur.consignmentQty += pos.physicalAvailableQty;
      }
      map.set(pos.warehouseId, cur);
    }
    for (const loc of warehouseLocations) {
      const cur = map.get(loc.warehouseId) || {
        ownedQty: 0,
        ownedValue: 0,
        consignmentQty: 0,
        reservedQty: 0,
        locationCount: 0,
      };
      cur.locationCount += 1;
      map.set(loc.warehouseId, cur);
    }
    return map;
  }, [warehouseStockPositions, warehouseLocations]);

  const filteredWarehouses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return warehouses.filter(
      (w) =>
        !q ||
        w.name.toLowerCase().includes(q) ||
        w.code.toLowerCase().includes(q) ||
        (w.managerName || '').toLowerCase().includes(q)
    );
  }, [warehouses, search]);

  const filteredLocations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return warehouseLocations.filter((l) => {
      if (selectedWarehouseFilter && l.warehouseId !== selectedWarehouseFilter) return false;
      if (!q) return true;
      return (
        l.name.toLowerCase().includes(q) ||
        l.code.toLowerCase().includes(q) ||
        l.warehouseName.toLowerCase().includes(q)
      );
    });
  }, [warehouseLocations, selectedWarehouseFilter, search]);

  const filteredReservations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stockReservations.filter((r) => {
      if (selectedWarehouseFilter && r.warehouseId !== selectedWarehouseFilter) return false;
      if (!q) return true;
      return (
        r.reservationNo.toLowerCase().includes(q) ||
        r.itemName.toLowerCase().includes(q) ||
        r.sourceRef.toLowerCase().includes(q) ||
        r.warehouseName.toLowerCase().includes(q)
      );
    });
  }, [stockReservations, selectedWarehouseFilter, search]);

  const whPagination = usePagination(filteredWarehouses, 20);
  const locPagination = usePagination(filteredLocations, 20);
  const resPagination = usePagination(filteredReservations, 20);

  const openNewWarehouse = async () => {
    const seq = await generateNextSequenceNumber('warehouse', 'WH', activeOrgId || ORG_ID).catch(
      () => `WH-${String(warehouses.length + 1).padStart(2, '0')}`
    );
    setWhForm({
      id: generateId('wh'),
      orgId: activeOrgId || ORG_ID,
      branchId: activeBranchId || branches[0]?.id,
      code: seq,
      name: '',
      warehouseType: 'branch',
      address: '',
      managerName: '',
      phone: '',
      allowConsignment: true,
      allowCommercial: true,
      isDefault: warehouses.length === 0,
      isActive: true,
      notes: '',
      createdBy: userProfile?.uid || '',
    });
    setIsNewWh(true);
    setWhModalOpen(true);
  };

  const openEditWarehouse = (w: Warehouse) => {
    setWhForm({ ...w });
    setIsNewWh(false);
    setWhModalOpen(true);
  };

  const handleSaveWarehouse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!whForm.name.trim() || !whForm.code.trim()) {
      notify('error', 'يجب إدخال كود واسم المستودع.');
      return;
    }
    try {
      await saveWarehouse(whForm, isNewWh);
      notify('success', isNewWh ? 'تمت إضافة المستودع بنجاح.' : 'تم تحديث بيانات المستودع.');
      setWhModalOpen(false);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ المستودع.');
    }
  };

  const openNewLocation = () => {
    const firstWh = warehouses[0];
    setLocForm({
      id: generateId('loc'),
      orgId: activeOrgId || ORG_ID,
      branchId: activeBranchId || branches[0]?.id,
      warehouseId: selectedWarehouseFilter || firstWh?.id || '',
      warehouseName: firstWh?.name || '',
      code: `LOC-${String(warehouseLocations.length + 1).padStart(3, '0')}`,
      name: '',
      kind: 'aisle',
      isQuarantine: false,
      isDamagedBay: false,
      isActive: true,
      notes: '',
      createdBy: userProfile?.uid || '',
    });
    setIsNewLoc(true);
    setLocModalOpen(true);
  };

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!locForm.warehouseId || !locForm.name.trim() || !locForm.code.trim()) {
      notify('error', 'يجب تحديد المستودع وكود واسم الموقع المخزني.');
      return;
    }
    try {
      await saveWarehouseLocation(locForm, isNewLoc);
      notify('success', isNewLoc ? 'تمت إضافة الموقع المخزني.' : 'تم تحديث الموقع المخزني.');
      setLocModalOpen(false);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ الموقع المخزني.');
    }
  };

  const openNewReservation = () => {
    const firstWh = warehouses.find((w) => w.allowCommercial && w.isActive) || warehouses[0];
    const firstItem = produceItems[0];
    setResForm({
      warehouseId: firstWh?.id || '',
      productId: firstItem?.id || '',
      unit: firstItem?.defaultUnit || '',
      qty: 1,
      batchNo: '',
      expiresAt: '',
      notes: '',
    });
    setResModalOpen(true);
  };

  const handleCreateReservation = async (e: React.FormEvent) => {
    e.preventDefault();
    const prod = produceItems.find((p) => p.id === resForm.productId);
    if (!resForm.warehouseId || !prod || resForm.qty <= 0) {
      notify('error', 'تحقق من المستودع والصنف والكمية المطلوب حجزها.');
      return;
    }
    try {
      await createStockReservation({
        warehouseId: resForm.warehouseId,
        productId: prod.id,
        itemName: prod.name,
        unit: resForm.unit || prod.defaultUnit,
        qty: resForm.qty,
        batchNo: resForm.batchNo || undefined,
        sourceType: 'manual',
        sourceId: `manual_${Date.now()}`,
        sourceRef: 'حجز يدوي',
        expiresAt: resForm.expiresAt || undefined,
        notes: resForm.notes,
      });
      notify('success', 'تم إنشاء حجز المخزون التجاري بنجاح.');
      setResModalOpen(false);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حجز الكمية.');
    }
  };

  const handleReleaseReservation = async (resId: string) => {
    try {
      await releaseStockReservation(resId, 'تحرير يدوي من شاشة المستودعات');
      notify('success', 'تم تحرير الحجز وإعادة الكمية إلى المتاح للبيع.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر تحرير الحجز.');
    }
  };

  const activeReservationsCount = stockReservations.filter(
    (r) => r.status === 'active' || r.status === 'partially_consumed'
  ).length;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-[#8fa59d]">المستودعات النشطة</div>
          <div className="text-xl font-bold text-slate-900 dark:text-[#e6ede9] mt-1 tabular-nums">
            {warehouses.filter((w) => w.isActive).length}
          </div>
        </div>
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-[#8fa59d]">مواقع التخزين والرفوف</div>
          <div className="text-xl font-bold text-slate-900 dark:text-[#e6ede9] mt-1 tabular-nums">
            {warehouseLocations.length}
          </div>
        </div>
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-[#8fa59d]">حجوزات البيع المفتوحة</div>
          <div className="text-xl font-bold text-amber-700 dark:text-amber-400 mt-1 tabular-nums">
            {activeReservationsCount}
          </div>
        </div>
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-[#8fa59d]">
            {showCosts ? 'قيمة المخزون التجاري المملوك' : 'بنود المخزون النشطة'}
          </div>
          <div className="text-xl font-bold text-teal-700 dark:text-emerald-400 mt-1 tabular-nums">
            {showCosts
              ? formatNum(
                  warehouseStockPositions
                    .filter((p) => p.ownership === 'agency_owned')
                    .reduce((s, p) => s + p.totalStockValue, 0)
                )
              : warehouseStockPositions.length}
          </div>
        </div>
      </div>

      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#192723] rounded-lg">
            {[
              { id: 'warehouses' as const, label: `المستودعات (${warehouses.length})` },
              { id: 'locations' as const, label: `المواقع والرفوف (${warehouseLocations.length})` },
              { id: 'reservations' as const, label: `حجوزات المخزون (${stockReservations.length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  tab === t.id
                    ? 'bg-paper text-slate-900 dark:text-[#e6ede9] shadow-sm font-semibold'
                    : 'text-slate-600 dark:text-[#a8bcb4]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab !== 'warehouses' && (
            <div className="w-52">
              <SearchableSelect
                ariaLabel="تصفية حسب المستودع"
                value={selectedWarehouseFilter}
                onChange={setSelectedWarehouseFilter}
                options={[
                  { value: '', label: 'كل المستودعات' },
                  ...warehouses.map((w) => ({ value: w.id, label: w.name, subLabel: w.code })),
                ]}
              />
            </div>
          )}

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 dark:text-[#738a82] absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث بالكود أو الاسم..."
              className="pr-9 pl-3 py-1.5 text-xs bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg w-52"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          {tab === 'warehouses' && canManageWarehouses && (
            <button
              type="button"
              onClick={openNewWarehouse}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              مستودع جديد
            </button>
          )}
          {tab === 'locations' && canManageWarehouses && (
            <button
              type="button"
              onClick={openNewLocation}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              موقع / رف جديد
            </button>
          )}
          {tab === 'reservations' && canDomain('sales.order') && (
            <button
              type="button"
              onClick={openNewReservation}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer"
            >
              <Lock className="w-4 h-4" />
              حجز كمية يدوياً
            </button>
          )}
        </div>
      </div>

      {tab === 'warehouses' && (
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <th className="px-3 py-3 font-semibold">الكود</th>
                  <th className="px-3 py-3 font-semibold">اسم المستودع</th>
                  <th className="px-3 py-3 font-semibold">النوع</th>
                  <th className="px-3 py-3 font-semibold">نطاق الملكية المسموح</th>
                  <th className="px-3 py-3 font-semibold">المسؤول</th>
                  <th className="px-3 py-3 font-semibold text-left">المواقع</th>
                  <th className="px-3 py-3 font-semibold text-left">رصيد مملوك</th>
                  <th className="px-3 py-3 font-semibold text-left">رصيد أمانات</th>
                  {showCosts && <th className="px-3 py-3 font-semibold text-left">قيمة المملوك</th>}
                  <th className="px-3 py-3 font-semibold">الحالة</th>
                  <th className="px-3 py-3 font-semibold">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {whPagination.paginatedItems.map((w) => {
                  const st = warehouseStatsMap.get(w.id);
                  return (
                    <tr key={w.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]">
                      <td className="px-3 py-2.5 font-mono text-slate-700 dark:text-[#c7d5cf]">{w.code}</td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-[#e6ede9]">
                        {w.name}
                        {w.isDefault && (
                          <span className="mr-2 text-[11px] font-medium text-teal-700 dark:text-emerald-400">
                            (افتراضي)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">
                        {WAREHOUSE_TYPE_LABELS[w.warehouseType] || w.warehouseType}
                      </td>
                      <td className="px-3 py-2.5 text-slate-700 dark:text-[#c7d5cf]">
                        {[
                          w.allowCommercial ? 'تجاري مملوك' : null,
                          w.allowConsignment ? 'أمانات مزارعين' : null,
                        ]
                          .filter(Boolean)
                          .join(' + ') || 'مقيد'}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">{w.managerName || '—'}</td>
                      <td className="px-3 py-2.5 text-left font-medium">{formatNum(st?.locationCount || 0)}</td>
                      <td className="px-3 py-2.5 text-left font-semibold text-teal-700 dark:text-emerald-400">
                        {formatNum(st?.ownedQty || 0)}
                      </td>
                      <td className="px-3 py-2.5 text-left text-slate-700 dark:text-[#c7d5cf]">
                        {formatNum(st?.consignmentQty || 0)}
                      </td>
                      {showCosts && (
                        <td className="px-3 py-2.5 text-left font-bold text-slate-900 dark:text-[#e6ede9]">
                          {formatNum(st?.ownedValue || 0)}
                        </td>
                      )}
                      <td className="px-3 py-2.5">
                        <span className={w.isActive ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-slate-400'}>
                          {w.isActive ? 'نشط' : 'موقوف'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        {canManageWarehouses && (
                          <button
                            type="button"
                            onClick={() => openEditWarehouse(w)}
                            className="inline-flex items-center gap-1 text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            تعديل
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {whPagination.paginatedItems.length === 0 && (
                  <tr>
                    <td colSpan={showCosts ? 11 : 10} className="px-4 py-8 text-center text-slate-500 dark:text-[#8fa59d]">
                      لا توجد مستودعات مطابقة لبحثك.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <PaginationControls
            page={whPagination.page}
            pageSize={whPagination.pageSize}
            totalItems={whPagination.totalItems}
            totalPages={whPagination.totalPages}
            onPageChange={whPagination.setPage}
            onPageSizeChange={whPagination.setPageSize}
          />
        </div>
      )}

      {tab === 'locations' && (
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <th className="px-3 py-3 font-semibold">الكود</th>
                  <th className="px-3 py-3 font-semibold">المستودع</th>
                  <th className="px-3 py-3 font-semibold">اسم الموقع / الرف</th>
                  <th className="px-3 py-3 font-semibold">النوع</th>
                  <th className="px-3 py-3 font-semibold">التخصيص</th>
                  <th className="px-3 py-3 font-semibold">الحالة</th>
                  <th className="px-3 py-3 font-semibold">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {locPagination.paginatedItems.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]">
                    <td className="px-3 py-2.5 font-mono">{l.code}</td>
                    <td className="px-3 py-2.5 font-medium">{l.warehouseName}</td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-[#e6ede9]">{l.name}</td>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">
                      {LOCATION_KIND_LABELS[l.kind] || l.kind}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">
                      {l.isDamagedBay ? 'مخصص للتالف' : l.isQuarantine ? 'فحص وحجر' : 'تخزين قياسي'}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={l.isActive ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-slate-400'}>
                        {l.isActive ? 'نشط' : 'موقوف'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      {canManageWarehouses && (
                        <button
                          type="button"
                          onClick={() => {
                            setLocForm({ ...l });
                            setIsNewLoc(false);
                            setLocModalOpen(true);
                          }}
                          className="inline-flex items-center gap-1 text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          تعديل
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {locPagination.paginatedItems.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500 dark:text-[#8fa59d]">
                      لا توجد مواقع مخزنية مسجلة بعد.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <PaginationControls
            page={locPagination.page}
            pageSize={locPagination.pageSize}
            totalItems={locPagination.totalItems}
            totalPages={locPagination.totalPages}
            onPageChange={locPagination.setPage}
            onPageSizeChange={locPagination.setPageSize}
          />
        </div>
      )}

      {tab === 'reservations' && (
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <th className="px-3 py-3 font-semibold">رقم الحجز</th>
                  <th className="px-3 py-3 font-semibold">التاريخ</th>
                  <th className="px-3 py-3 font-semibold">المستودع</th>
                  <th className="px-3 py-3 font-semibold">الصنف</th>
                  <th className="px-3 py-3 font-semibold">المرجع</th>
                  <th className="px-3 py-3 font-semibold text-left">المحجوز</th>
                  <th className="px-3 py-3 font-semibold text-left">المسلم</th>
                  <th className="px-3 py-3 font-semibold text-left">المتبقي</th>
                  <th className="px-3 py-3 font-semibold">الحالة</th>
                  <th className="px-3 py-3 font-semibold">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {resPagination.paginatedItems.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]">
                    <td className="px-3 py-2.5 font-mono font-semibold">{r.reservationNo}</td>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">{formatDateSlash(r.date)}</td>
                    <td className="px-3 py-2.5">{r.warehouseName}</td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-[#e6ede9]">
                      {r.itemName} <span className="text-slate-400 font-normal">({r.unit})</span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-600 dark:text-[#a8bcb4]">{r.sourceRef}</td>
                    <td className="px-3 py-2.5 text-left">{formatNum(r.reservedBaseQty)}</td>
                    <td className="px-3 py-2.5 text-left">{formatNum(r.consumedBaseQty)}</td>
                    <td className="px-3 py-2.5 text-left font-bold text-amber-700 dark:text-amber-400">
                      {formatNum(r.remainingBaseQty)}
                    </td>
                    <td className="px-3 py-2.5 font-medium">
                      {r.status === 'active'
                        ? 'محجوز نشط'
                        : r.status === 'partially_consumed'
                          ? 'مسلّم جزئياً'
                          : r.status === 'consumed'
                            ? 'مستهلك بالكامل'
                            : 'محرر'}
                    </td>
                    <td className="px-3 py-2.5">
                      {(r.status === 'active' || r.status === 'partially_consumed') &&
                        (canManageWarehouses || canDomain('sales.order')) && (
                          <button
                            type="button"
                            onClick={() => void handleReleaseReservation(r.id)}
                            className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                          >
                            <Unlock className="w-3.5 h-3.5" />
                            تحرير
                          </button>
                        )}
                    </td>
                  </tr>
                ))}
                {resPagination.paginatedItems.length === 0 && (
                  <tr>
                    <td colSpan={10} className="px-4 py-8 text-center text-slate-500 dark:text-[#8fa59d]">
                      لا توجد حجوزات مخزنية حالياً.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <PaginationControls
            page={resPagination.page}
            pageSize={resPagination.pageSize}
            totalItems={resPagination.totalItems}
            totalPages={resPagination.totalPages}
            onPageChange={resPagination.setPage}
            onPageSizeChange={resPagination.setPageSize}
          />
        </div>
      )}

      {/* Warehouse Modal */}
      {whModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveWarehouse}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-xl w-full p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <div className="flex items-center gap-2">
                <WarehouseIcon className="w-4 h-4 text-teal-700 dark:text-emerald-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">
                  {isNewWh ? 'إضافة مستودع جديد' : 'تعديل بيانات المستودع'}
                </h3>
              </div>
              <button type="button" onClick={() => setWhModalOpen(false)} className="text-slate-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">كود المستودع *</label>
                <input
                  type="text"
                  required
                  value={whForm.code}
                  onChange={(e) => setWhForm({ ...whForm, code: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">اسم المستودع *</label>
                <input
                  type="text"
                  required
                  value={whForm.name}
                  onChange={(e) => setWhForm({ ...whForm, name: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">نوع المستودع</label>
                <SearchableSelect
                  value={whForm.warehouseType}
                  onChange={(val) => setWhForm({ ...whForm, warehouseType: val as WarehouseType })}
                  options={Object.entries(WAREHOUSE_TYPE_LABELS).map(([k, v]) => ({ value: k, label: v }))}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الفرع التابع</label>
                <SearchableSelect
                  value={whForm.branchId || ''}
                  onChange={(val) => setWhForm({ ...whForm, branchId: val })}
                  options={branches.map((b) => ({ value: b.id, label: b.name }))}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">أمين المستودع</label>
                <input
                  type="text"
                  value={whForm.managerName || ''}
                  onChange={(e) => setWhForm({ ...whForm, managerName: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">رقم الهاتف</label>
                <input
                  type="text"
                  value={whForm.phone || ''}
                  onChange={(e) => setWhForm({ ...whForm, phone: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">العنوان</label>
              <input
                type="text"
                value={whForm.address || ''}
                onChange={(e) => setWhForm({ ...whForm, address: e.target.value })}
                className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={whForm.allowCommercial}
                  onChange={(e) => setWhForm({ ...whForm, allowCommercial: e.target.checked })}
                />
                <span>يستقبل مملوك</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={whForm.allowConsignment}
                  onChange={(e) => setWhForm({ ...whForm, allowConsignment: e.target.checked })}
                />
                <span>يستقبل أمانات</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={whForm.isDefault}
                  onChange={(e) => setWhForm({ ...whForm, isDefault: e.target.checked })}
                />
                <span>افتراضي</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={whForm.isActive}
                  onChange={(e) => setWhForm({ ...whForm, isActive: e.target.checked })}
                />
                <span>نشط</span>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#263934]">
              <button
                type="button"
                onClick={() => setWhModalOpen(false)}
                className="px-4 py-2 border border-slate-200 dark:border-[#263934] rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg hover:bg-teal-800 cursor-pointer"
              >
                حفظ المستودع
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Location Modal */}
      {locModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveLocation}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-lg w-full p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-teal-700 dark:text-emerald-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">
                  {isNewLoc ? 'إضافة موقع / رف مخزني' : 'تعديل موقع مخزني'}
                </h3>
              </div>
              <button type="button" onClick={() => setLocModalOpen(false)} className="text-slate-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المستودع *</label>
                <SearchableSelect
                  value={locForm.warehouseId}
                  onChange={(val) => {
                    const wh = warehouses.find((w) => w.id === val);
                    setLocForm({ ...locForm, warehouseId: val, warehouseName: wh?.name || '' });
                  }}
                  options={warehouses.map((w) => ({ value: w.id, label: w.name, subLabel: w.code }))}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">كود الموقع *</label>
                <input
                  type="text"
                  required
                  value={locForm.code}
                  onChange={(e) => setLocForm({ ...locForm, code: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">اسم الموقع *</label>
                <input
                  type="text"
                  required
                  value={locForm.name}
                  onChange={(e) => setLocForm({ ...locForm, name: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">تصنيف الموقع</label>
                <SearchableSelect
                  value={locForm.kind}
                  onChange={(val) => setLocForm({ ...locForm, kind: val as LocationKind })}
                  options={Object.entries(LOCATION_KIND_LABELS).map(([k, v]) => ({ value: k, label: v }))}
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(locForm.isQuarantine)}
                  onChange={(e) => setLocForm({ ...locForm, isQuarantine: e.target.checked })}
                />
                <span>منطقة فحص وحجر</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(locForm.isDamagedBay)}
                  onChange={(e) => setLocForm({ ...locForm, isDamagedBay: e.target.checked })}
                />
                <span>منطقة تالف</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={locForm.isActive}
                  onChange={(e) => setLocForm({ ...locForm, isActive: e.target.checked })}
                />
                <span>نشط</span>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#263934]">
              <button
                type="button"
                onClick={() => setLocModalOpen(false)}
                className="px-4 py-2 border border-slate-200 dark:border-[#263934] rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg hover:bg-teal-800 cursor-pointer"
              >
                حفظ الموقع
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Manual Stock Reservation Modal */}
      {resModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateReservation}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-lg w-full p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <div className="flex items-center gap-2">
                <Boxes className="w-4 h-4 text-teal-700 dark:text-emerald-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">حجز كمية من المخزون التجاري</h3>
              </div>
              <button type="button" onClick={() => setResModalOpen(false)} className="text-slate-400 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المستودع *</label>
                <SearchableSelect
                  value={resForm.warehouseId}
                  onChange={(val) => setResForm({ ...resForm, warehouseId: val })}
                  options={warehouses
                    .filter((w) => w.allowCommercial && w.isActive)
                    .map((w) => ({ value: w.id, label: w.name }))}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الصنف *</label>
                <SearchableSelect
                  value={resForm.productId}
                  onChange={(val) => {
                    const item = produceItems.find((p) => p.id === val);
                    setResForm({ ...resForm, productId: val, unit: item?.defaultUnit || '' });
                  }}
                  options={produceItems.map((p) => ({ value: p.id, label: p.name, subLabel: p.defaultUnit }))}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الوحدة</label>
                <input
                  type="text"
                  value={resForm.unit}
                  onChange={(e) => setResForm({ ...resForm, unit: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الكمية المحجوزة *</label>
                <input
                  type="number"
                  min={0.01}
                  step="any"
                  value={resForm.qty}
                  onChange={(e) => setResForm({ ...resForm, qty: Number(e.target.value) })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">رقم الدفعة (اختياري)</label>
                <input
                  type="text"
                  value={resForm.batchNo}
                  onChange={(e) => setResForm({ ...resForm, batchNo: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">تاريخ الانتهاء</label>
                <input
                  type="date"
                  value={resForm.expiresAt}
                  onChange={(e) => setResForm({ ...resForm, expiresAt: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">ملاحظات</label>
              <input
                type="text"
                value={resForm.notes}
                onChange={(e) => setResForm({ ...resForm, notes: e.target.value })}
                className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#263934]">
              <button
                type="button"
                onClick={() => setResModalOpen(false)}
                className="px-4 py-2 border border-slate-200 dark:border-[#263934] rounded-lg cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-teal-700 text-white font-semibold rounded-lg hover:bg-teal-800 cursor-pointer"
              >
                تأكيد الحجز
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
