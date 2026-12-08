import React, { useMemo, useState } from 'react';
import { Ban, CheckCircle2, ExternalLink, FileText, History, Plus, Printer, Search, Trash2, X } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { MARKETING_CENTERS, ORG_ID, WAREHOUSES } from '../data/seedData';
import { postConsignmentReceipt, saveConsignment, softDeleteRecord, updateConsignmentStatus } from '../services/erpService';
import { ConsignmentReceipt } from '../types/accounting';
import { calculateInvoiceTotals, formatDateSlash, formatNum, generateId, getDefaultDocumentDateRange } from '../utils/format';
import { PrintableConsignmentReceipt } from './PrintableVoucher';
import { SearchableSelect } from './SearchableSelect';

export const ConsignmentsWorkspace: React.FC = () => {
  const {
    consignments,
    invoices,
    inventoryMovements,
    farmers,
    brokers,
    produceItems,
    measureUnits,
    openInvoiceById,
    userProfile,
    activeOrgId,
    systemSettings,
    isOnline,
    isOfflineSession,
    saveWithOfflineFallback,
    can,
    notify,
  } = useErp();

  const defaultRange = useMemo(() => getDefaultDocumentDateRange(systemSettings, '', ''), [systemSettings]);
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState(defaultRange.fromDate);
  const [toDate, setToDate] = useState(defaultRange.toDate);
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'approved' | 'posted' | 'cancelled'>('all');
  const [editing, setEditing] = useState<ConsignmentReceipt | null>(null);
  const [printing, setPrinting] = useState<ConsignmentReceipt | null>(null);
  const [historyTarget, setHistoryTarget] = useState<ConsignmentReceipt | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ConsignmentReceipt | null>(null);
  const [deleteReason, setDeleteReason] = useState('');

  const filtered = useMemo(() => {
    return consignments.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (fromDate && c.date < fromDate) return false;
      if (toDate && c.date > toDate) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          c.receiptNo.toLowerCase().includes(q) ||
          c.farmerName.toLowerCase().includes(q) ||
          c.item.toLowerCase().includes(q) ||
          c.batchNo.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [consignments, statusFilter, fromDate, toDate, search]);

  const startNew = () => {
    const firstFarmer = farmers[0];
    const firstItem = produceItems[0];
    const now = new Date();
    const num = 1044 + consignments.length;
    setEditing({
      id: generateId('con'),
      receiptNo: `CR-${num}`,
      date: now.toISOString().slice(0, 10),
      time: now.toTimeString().slice(0, 5),
      farmerId: firstFarmer?.id || '',
      farmerName: firstFarmer?.name || '',
      brokerName: brokers[0]?.name || '',
      branch: userProfile?.branch || 'الفرع الرئيسي',
      center: MARKETING_CENTERS[0],
      warehouse: WAREHOUSES[0],
      item: firstItem?.name || 'بطاط',
      grade: 'درجة أولى',
      packageType: firstItem?.defaultUnit || 'سلة',
      packageCount: 50,
      soldCount: 0,
      remainingCount: 50,
      grossWeight: 1150,
      netWeight: 1100,
      unit: firstItem?.defaultUnit || 'سلة',
      batchNo: `B-${now.toISOString().slice(0, 10).replace(/-/g, '')}-${num}`,
      notes: '',
      attachmentNote: '',
      status: 'draft',
      isPosted: false,
      orgId: activeOrgId || ORG_ID,
      createdBy: userProfile?.uid || '',
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (!editing.farmerId || editing.packageCount <= 0) {
      notify('error', 'يرجى تحديد المزارع وعدد العبوات بشكل صحيح.');
      return;
    }
    try {
      const isNew = !consignments.some((c) => c.id === editing.id);
      const updated: ConsignmentReceipt = {
        ...editing,
        orgId: activeOrgId,
        remainingCount: Math.max(0, editing.packageCount - (editing.soldCount || 0)),
      };
      const { savedOffline } = await saveWithOfflineFallback({
        onlineAction: () => saveConsignment(updated, isNew),
        offlineDraft: {
          idempotencyKey: `con_${updated.id}`,
          orgId: activeOrgId,
          entityType: 'consignment',
          title: `أمانة #${updated.receiptNo} - ${updated.farmerName}`,
          payload: updated,
          isNew,
          createdAt: new Date().toISOString(),
          syncStatus: 'pending',
        },
      });
      let autoPosted = false;
      if (
        !savedOffline &&
        systemSettings.autoPostEntries &&
        isOnline &&
        !isOfflineSession &&
        can('post') &&
        !updated.isPosted &&
        updated.status !== 'cancelled'
      ) {
        try {
          await postConsignmentReceipt(updated);
          autoPosted = true;
        } catch (postErr) {
          notify(
            'warning',
            postErr instanceof Error ? `تم حفظ السند ولكن تعذر الترحيل التلقائي: ${postErr.message}` : 'تم الحفظ وتعذر الترحيل التلقائي'
          );
        }
      }
      notify(
        savedOffline ? 'info' : 'success',
        savedOffline
          ? 'تم حفظ مسودة استلام الأمانة محلياً وسيتم مزامنتها تلقائياً عند توفر الاتصال.'
          : autoPosted
            ? `تم حفظ وترحيل سند استلام الأمانة ${updated.receiptNo} وإضافته للمخزون تلقائياً`
            : `تم حفظ سند استلام الأمانة ${updated.receiptNo}`
      );
      setEditing(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ سند الأمانة');
    }
  };

  const handleApprove = async (c: ConsignmentReceipt) => {
    if (!isOnline || isOfflineSession) {
      notify('warning', 'اعتماد السند يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
      return;
    }
    try {
      await updateConsignmentStatus(c, 'approved');
      notify('success', `تم اعتماد السند ${c.receiptNo}`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر اعتماد السند');
    }
  };

  const handleRejectOrCancel = async (c: ConsignmentReceipt) => {
    if (!isOnline || isOfflineSession) {
      notify('warning', 'رفض أو إلغاء السند يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
      return;
    }
    try {
      await updateConsignmentStatus(c, 'cancelled', 'رفض / إلغاء من شاشة الاستلام');
      notify('success', `تم إلغاء / رفض السند ${c.receiptNo}`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر إلغاء السند');
    }
  };

  const handlePost = async (c: ConsignmentReceipt) => {
    if (!isOnline || isOfflineSession) {
      notify('warning', 'ترحيل الأمانة للمخزون يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
      return;
    }
    try {
      await postConsignmentReceipt(c);
      notify('success', `تم ترحيل الأمانة ${c.receiptNo} وإضافة الكمية للمخزون`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر الترحيل');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    if (!isOnline || isOfflineSession) {
      notify('warning', 'حذف سندات الأمانة يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
      return;
    }
    try {
      await softDeleteRecord('consignments', deleteTarget.id, deleteReason, `أمانة ${deleteTarget.receiptNo}`);
      notify('success', 'تم نقل سند الاستلام إلى سلة المحذوفات');
      setDeleteTarget(null);
      setDeleteReason('');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حذف سند الأمانة');
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 dark:text-[#738a82] absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث برقم السند أو المزارع أو الصنف..."
              className="pr-9 pl-3 py-2 text-xs bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg w-64 focus:outline-none focus:border-teal-600"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#192723] rounded-lg">
            {([
              ['all', 'الكل'],
              ['draft', 'مسودة'],
              ['approved', 'معتمد'],
              ['posted', 'مرحّل'],
              ['cancelled', 'مرفوض/ملغي'],
            ] as const).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                  statusFilter === val ? 'bg-paper text-slate-900 dark:text-[#e6ede9] shadow-sm' : 'text-slate-600 dark:text-[#a8bcb4]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <input
            type="date"
            aria-label="من تاريخ"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="px-2.5 py-1.5 text-xs bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg"
          />
          <input
            type="date"
            aria-label="إلى تاريخ"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="px-2.5 py-1.5 text-xs bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg"
          />
        </div>

        {can('create') && (
          <button
            type="button"
            onClick={startNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            سند استلام أمانة جديد
          </button>
        )}
      </div>

      {/* Consignments Table */}
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right tabular-nums">
            <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
              <tr>
                <th className="px-3 py-3 font-semibold">رقم السند</th>
                <th className="px-3 py-3 font-semibold">التاريخ والوقت</th>
                <th className="px-3 py-3 font-semibold">المزارع</th>
                <th className="px-3 py-3 font-semibold">الدلال</th>
                <th className="px-3 py-3 font-semibold">الصنف والدرجة</th>
                <th className="px-3 py-3 font-semibold">المخزن والدفعة</th>
                <th className="px-3 py-3 font-semibold text-left">العبوات</th>
                <th className="px-3 py-3 font-semibold text-left">المتبقي</th>
                <th className="px-3 py-3 font-semibold text-left">الصافي (كجم)</th>
                <th className="px-3 py-3 font-semibold">الحالة</th>
                <th className="px-3 py-3 font-semibold text-left">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-10 text-center text-slate-500 dark:text-[#8fa59d]">
                    لا توجد سندات استلام أمانات مطابقة للبحث.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]">
                    <td className="px-3 py-2.5 font-mono font-semibold text-slate-900 dark:text-[#e6ede9]">{c.receiptNo}</td>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">
                      {formatDateSlash(c.date)} · {c.time}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-slate-900 dark:text-[#e6ede9]">{c.farmerName}</td>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">{c.brokerName}</td>
                    <td className="px-3 py-2.5 text-slate-800 dark:text-[#dce5e0]">
                      {c.item} <span className="text-slate-400 dark:text-[#738a82]">· {c.grade}</span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">
                      <div>{c.warehouse}</div>
                      <div className="text-[11px] font-mono text-slate-400 dark:text-[#738a82]">{c.batchNo}</div>
                    </td>
                    <td className="px-3 py-2.5 text-left font-semibold text-slate-900 dark:text-[#e6ede9]">
                      {formatNum(c.packageCount)} {c.unit}
                    </td>
                    <td className="px-3 py-2.5 text-left font-semibold text-teal-700 dark:text-emerald-400">
                      {formatNum(c.remainingCount)}
                    </td>
                    <td className="px-3 py-2.5 text-left text-slate-700 dark:text-[#c7d5cf]">{formatNum(c.netWeight)}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`text-xs font-medium ${
                          c.status === 'posted'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : c.status === 'approved'
                              ? 'text-teal-700 dark:text-emerald-300'
                              : c.status === 'cancelled'
                                ? 'text-rose-700 dark:text-rose-400'
                                : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {c.status === 'posted' ? 'مرحّل للمخزون' : c.status === 'approved' ? 'معتمد' : c.status === 'cancelled' ? 'مرفوض / ملغي' : 'مسودة'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setHistoryTarget(c)}
                          className="p-1 text-slate-500 dark:text-[#8fa59d] hover:text-teal-700 dark:hover:text-emerald-400 cursor-pointer"
                          title="سجل الأمانة والكميات المتبقية"
                        >
                          <History className="w-3.5 h-3.5" />
                        </button>
                        {!c.isPosted && c.status !== 'cancelled' && can('update') && (
                          <button
                            type="button"
                            onClick={() => setEditing(c)}
                            className="px-2 py-1 text-[11px] border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded hover:bg-slate-100 dark:hover:bg-[#1f302b] cursor-pointer"
                          >
                            تعديل
                          </button>
                        )}
                        {c.status === 'draft' && can('approve') && (
                          <button
                            type="button"
                            onClick={() => handleApprove(c)}
                            className="px-2 py-1 text-[11px] text-teal-700 dark:text-emerald-400 border border-teal-200 dark:border-emerald-800/60 rounded hover:bg-teal-50 dark:hover:bg-emerald-950/50 cursor-pointer"
                          >
                            اعتماد
                          </button>
                        )}
                        {!c.isPosted && c.status !== 'cancelled' && (can('reject') || can('cancel')) && (
                          <button
                            type="button"
                            onClick={() => handleRejectOrCancel(c)}
                            className="p-1 text-amber-700 dark:text-amber-400 hover:text-rose-700 dark:hover:text-rose-400 cursor-pointer"
                            title="رفض / إلغاء"
                          >
                            <Ban className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {!c.isPosted && c.status !== 'cancelled' && can('post') && (
                          <button
                            type="button"
                            onClick={() => handlePost(c)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-teal-700 text-white rounded hover:bg-teal-800 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            ترحيل
                          </button>
                        )}
                        {can('print') && (
                          <button
                            type="button"
                            onClick={() => setPrinting(c)}
                            className="p-1 text-slate-600 dark:text-[#a8bcb4] hover:text-slate-900 dark:hover:text-[#e6ede9] cursor-pointer"
                            title="طباعة"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {!c.isPosted && can('delete') && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(c)}
                            className="p-1 text-rose-600 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-300 cursor-pointer"
                            title="حذف"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-3xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-teal-700 dark:text-emerald-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">بيانات سند استلام الأمانة</h3>
              </div>
              <button type="button" onClick={() => setEditing(null)} className="text-slate-400 dark:text-[#738a82] hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">رقم السند</label>
                <input
                  type="text"
                  required
                  value={editing.receiptNo}
                  onChange={(e) => setEditing({ ...editing, receiptNo: e.target.value })}
                  className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">التاريخ</label>
                <input
                  type="date"
                  required
                  value={editing.date}
                  onChange={(e) => setEditing({ ...editing, date: e.target.value })}
                  className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الوقت</label>
                <input
                  type="time"
                  value={editing.time}
                  onChange={(e) => setEditing({ ...editing, time: e.target.value })}
                  className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>

              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المزارع / المورد</label>
                <SearchableSelect
                  value={editing.farmerId}
                  onChange={(val) => {
                    const f = farmers.find((x) => x.id === val);
                    setEditing({ ...editing, farmerId: val, farmerName: f?.name || '' });
                  }}
                  options={farmers.map((f) => ({
                    value: f.id,
                    label: f.name,
                    keywords: f.code,
                  }))}
                  placeholder="اختر المزارع / المورد..."
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الدلال المسؤول</label>
                <SearchableSelect
                  value={editing.brokerName}
                  onChange={(val) => setEditing({ ...editing, brokerName: val })}
                  options={brokers.map((b) => ({
                    value: b.name,
                    label: b.name,
                    keywords: b.code,
                  }))}
                  placeholder="اختر الدلال..."
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">مركز التسويق</label>
                <SearchableSelect
                  value={editing.center}
                  onChange={(val) => setEditing({ ...editing, center: val })}
                  options={MARKETING_CENTERS.map((c) => ({
                    value: c,
                    label: c,
                  }))}
                  placeholder="اختر مركز التسويق..."
                />
              </div>

              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المخزن</label>
                <SearchableSelect
                  value={editing.warehouse}
                  onChange={(val) => setEditing({ ...editing, warehouse: val })}
                  options={WAREHOUSES.map((w) => ({
                    value: w,
                    label: w,
                  }))}
                  placeholder="اختر المخزن..."
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الصنف الزراعي</label>
                <SearchableSelect
                  value={editing.item}
                  onChange={(val) => setEditing({ ...editing, item: val })}
                  options={produceItems.map((p) => ({
                    value: p.name,
                    label: p.name,
                    keywords: p.code,
                  }))}
                  placeholder="اختر الصنف..."
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الدرجة / الجودة</label>
                <input
                  type="text"
                  value={editing.grade}
                  onChange={(e) => setEditing({ ...editing, grade: e.target.value })}
                  className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>

              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">نوع العبوة / الوحدة</label>
                <SearchableSelect
                  value={editing.unit}
                  onChange={(val) => setEditing({ ...editing, unit: val, packageType: val })}
                  options={measureUnits.map((u) => ({
                    value: u.name,
                    label: u.name,
                  }))}
                  placeholder="اختر نوع العبوة..."
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">عدد العبوات</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={editing.packageCount}
                  onChange={(e) => setEditing({ ...editing, packageCount: Number(e.target.value) })}
                  className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">رقم الدفعة (Batch)</label>
                <input
                  type="text"
                  required
                  value={editing.batchNo}
                  onChange={(e) => setEditing({ ...editing, batchNo: e.target.value })}
                  className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg font-mono"
                />
              </div>

              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الوزن الإجمالي (كجم)</label>
                <input
                  type="number"
                  min={0}
                  value={editing.grossWeight}
                  onChange={(e) => setEditing({ ...editing, grossWeight: Number(e.target.value) })}
                  className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الوزن الصافي (كجم)</label>
                <input
                  type="number"
                  min={0}
                  value={editing.netWeight}
                  onChange={(e) => setEditing({ ...editing, netWeight: Number(e.target.value) })}
                  className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">مرجع المرفقات / البوليصة</label>
                <input
                  type="text"
                  value={editing.attachmentNote || ''}
                  onChange={(e) => setEditing({ ...editing, attachmentNote: e.target.value })}
                  placeholder="رقم بوليصة النقل أو المرفق"
                  className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg"
                />
              </div>
            </div>

            <div className="text-xs">
              <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الملاحظات</label>
              <textarea
                rows={2}
                value={editing.notes}
                onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg"
              />
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#263934]">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 text-xs border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer"
              >
                حفظ السند
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Print Preview Modal */}
      {printing && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-3xl w-full p-5 space-y-4">
            <div className="no-print flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <span className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">معاينة طباعة سند الأمانة</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-4 py-1.5 text-xs font-semibold bg-teal-700 text-white rounded-lg cursor-pointer"
                >
                  طباعة
                </button>
                <button
                  type="button"
                  onClick={() => setPrinting(null)}
                  className="px-3 py-1.5 text-xs border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg cursor-pointer"
                >
                  إغلاق
                </button>
              </div>
            </div>
            <div className="bg-white text-slate-900 rounded-lg p-3 overflow-x-auto">
              <PrintableConsignmentReceipt consignment={printing} />
            </div>
          </div>
        </div>
      )}

      {/* History & Linked Invoices Modal */}
      {historyTarget && (() => {
        const linkedInvoices = invoices.filter((i) => i.consignmentId === historyTarget.id);
        const linkedMoves = inventoryMovements.filter(
          (m) => m.sourceId === historyTarget.id || m.batchNo === historyTarget.batchNo
        );
        return (
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-3xl w-full p-5 space-y-4 text-xs">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-teal-700 dark:text-emerald-400" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">
                    تاريخ الأمانة #{historyTarget.receiptNo} — {historyTarget.farmerName}
                  </h3>
                </div>
                <button type="button" onClick={() => setHistoryTarget(null)} className="text-slate-400 hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-3 tabular-nums">
                <div className="p-3 bg-slate-50 dark:bg-[#192723] rounded-lg border border-slate-200 dark:border-[#263934]">
                  <div className="text-slate-500 dark:text-[#8fa59d]">الكمية المستلمة</div>
                  <div className="text-base font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">
                    {formatNum(historyTarget.packageCount)} {historyTarget.unit}
                  </div>
                </div>
                <div className="p-3 bg-slate-50 dark:bg-[#192723] rounded-lg border border-slate-200 dark:border-[#263934]">
                  <div className="text-slate-500 dark:text-[#8fa59d]">الكمية المباعة / المصروفة</div>
                  <div className="text-base font-bold text-amber-700 dark:text-amber-400 mt-0.5">
                    {formatNum(historyTarget.soldCount)} {historyTarget.unit}
                  </div>
                </div>
                <div className="p-3 bg-teal-50 dark:bg-emerald-950/50 rounded-lg border border-teal-200 dark:border-emerald-800/60">
                  <div className="text-teal-700 dark:text-emerald-400">الرصيد المتبقي</div>
                  <div className="text-base font-bold text-teal-900 dark:text-emerald-200 mt-0.5">
                    {formatNum(historyTarget.remainingCount)} {historyTarget.unit}
                  </div>
                </div>
              </div>

              <div>
                <h4 className="font-bold text-slate-900 dark:text-[#e6ede9] mb-2">الفواتير المرتبطة ({linkedInvoices.length})</h4>
                <div className="border border-slate-200 dark:border-[#263934] rounded-lg overflow-hidden">
                  <table className="w-full tabular-nums">
                    <thead className="bg-slate-50 dark:bg-[#192723] text-slate-600 dark:text-[#a8bcb4]">
                      <tr>
                        <th className="px-3 py-2 text-right">المرجع</th>
                        <th className="px-3 py-2 text-right">التاريخ</th>
                        <th className="px-3 py-2 text-left">الكمية المباعة</th>
                        <th className="px-3 py-2 text-left">إجمالي المبيعات</th>
                        <th className="px-3 py-2 text-center">الحالة</th>
                        <th className="px-3 py-2 text-center">فتح</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                      {linkedInvoices.map((inv) => {
                        const t = calculateInvoiceTotals(inv);
                        return (
                          <tr key={inv.id}>
                            <td className="px-3 py-2 font-mono font-bold">{inv.refNo}</td>
                            <td className="px-3 py-2">{formatDateSlash(inv.date)}</td>
                            <td className="px-3 py-2 text-left">{formatNum(t.totalQty)}</td>
                            <td className="px-3 py-2 text-left">{formatNum(t.totalSales)}</td>
                            <td className="px-3 py-2 text-center">{inv.isPosted ? 'مرحلة' : inv.status}</td>
                            <td className="px-3 py-2 text-center">
                              <button
                                type="button"
                                onClick={() => {
                                  setHistoryTarget(null);
                                  openInvoiceById(inv.id);
                                }}
                                className="text-teal-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                              >
                                فتح
                                <ExternalLink className="w-3 h-3" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                      {linkedInvoices.length === 0 && (
                        <tr>
                          <td colSpan={6} className="px-3 py-4 text-center text-slate-400 dark:text-[#738a82]">لم تُربط فواتير مبيعات بهذا السند بعد</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h4 className="font-bold text-slate-900 dark:text-[#e6ede9] mb-2">حركات المخزون ({linkedMoves.length})</h4>
                <div className="border border-slate-200 dark:border-[#263934] rounded-lg overflow-hidden">
                  <table className="w-full tabular-nums">
                    <thead className="bg-slate-50 dark:bg-[#192723] text-slate-600 dark:text-[#a8bcb4]">
                      <tr>
                        <th className="px-3 py-2 text-right">رقم الحركة</th>
                        <th className="px-3 py-2 text-right">التاريخ</th>
                        <th className="px-3 py-2 text-right">النوع</th>
                        <th className="px-3 py-2 text-left">وارد</th>
                        <th className="px-3 py-2 text-left">صادر</th>
                        <th className="px-3 py-2 text-right">البيان</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                      {linkedMoves.map((m) => (
                        <tr key={m.id}>
                          <td className="px-3 py-2 font-mono">{m.movementNo}</td>
                          <td className="px-3 py-2">{formatDateSlash(m.date)}</td>
                          <td className="px-3 py-2">{m.type === 'receive' ? 'استلام' : m.type === 'issue' ? 'صرف' : m.type === 'return' ? 'مرتجع' : m.type}</td>
                          <td className="px-3 py-2 text-left text-emerald-700 dark:text-emerald-400">{m.qtyIn > 0 ? formatNum(m.qtyIn) : '—'}</td>
                          <td className="px-3 py-2 text-left text-rose-700 dark:text-rose-400">{m.qtyOut > 0 ? formatNum(m.qtyOut) : '—'}</td>
                          <td className="px-3 py-2 text-slate-600 dark:text-[#a8bcb4]">{m.notes}</td>
                        </tr>
                      ))}
                      {linkedMoves.length === 0 && (
                        <tr>
                          <td colSpan={6} className="px-3 py-4 text-center text-slate-400 dark:text-[#738a82]">لا توجد حركات مخزنية بعد</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex justify-end">
                <button type="button" onClick={() => setHistoryTarget(null)} className="px-4 py-2 bg-slate-900 dark:bg-teal-700 text-white rounded-lg cursor-pointer">
                  إغلاق
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Soft Delete Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-md w-full p-5 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">تأكيد حذف سند الأمانة {deleteTarget.receiptNo}</h3>
            <p className="text-slate-600 dark:text-[#a8bcb4]">سيتم نقل السند إلى سلة المحذوفات مع الاحتفاظ بسجل التدقيق.</p>
            <div>
              <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">سبب الحذف (إلزامي)</label>
              <input
                type="text"
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                className="w-full px-3 py-2 bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-200 dark:border-[#263934] rounded-lg"
                placeholder="مثال: تكرار إدخال أو خطأ في البيانات"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteTarget(null)} className="px-3 py-1.5 border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg cursor-pointer">
                إلغاء
              </button>
              <button
                type="button"
                disabled={!deleteReason.trim()}
                onClick={handleDelete}
                className="px-4 py-1.5 bg-rose-700 text-white rounded-lg disabled:opacity-50 cursor-pointer"
              >
                تأكيد الحذف المنطقي
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
