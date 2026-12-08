import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Coins,
  Download,
  Edit3,
  FileSpreadsheet,
  History,
  Layers,
  Plus,
  Search,
  Sprout,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { ORG_ID } from '../data/seedData';
import { saveCurrencyWithHistory, saveMasterRecord, saveProductUnitConversion, softDeleteRecord } from '../services/erpService';
import {
  AccountCategory,
  AccountGroup,
  AccountNature,
  Currency,
  CustomerGroup,
  InventoryValuationMethod,
  ItemCategory,
  MeasureUnit,
  ProduceItem,
  ProductType,
  ProductUnitConversion,
  SupplierGroup,
} from '../types/accounting';
import { formatDateSlash, formatNum, generateId } from '../utils/format';
import {
  downloadExcelTemplate,
  exportToExcel,
  parseExcelBoolean,
  parseExcelFile,
  pickExcelField,
} from '../utils/excel';
import { SearchableSelect } from './SearchableSelect';

const ITEM_CATEGORIES: ItemCategory[] = [
  'خضروات',
  'فواكه',
  'ورقيات',
  'حبوب وبقوليات',
  'مواد تغليف',
  'مستلزمات زراعية',
  'منتجات أخرى',
];
const PRODUCT_TYPE_LABELS: Record<ProductType, string> = {
  agricultural: 'محصول زراعي',
  commercial: 'صنف تجاري مملوك',
  packaging: 'مواد تغليف وعبوات',
  supplies: 'مستلزمات زراعية',
};
const ACCOUNT_CATEGORIES: AccountCategory[] = ['أصول', 'التزامات', 'حقوق ملكية', 'إيرادات', 'مصروفات'];

const DeletePrompt: React.FC<{
  target: { col: string; id: string; label: string } | null;
  onClose: () => void;
}> = ({ target, onClose }) => {
  const { isOnline, isOfflineSession, notify } = useErp();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  if (!target) return null;

  const handleConfirm = async () => {
    if (!isOnline || isOfflineSession) {
      notify('warning', 'الحذف المنطقي للسجلات يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
      return;
    }
    setBusy(true);
    try {
      await softDeleteRecord(target.col, target.id, reason || 'حذف من شاشة التصنيفات', target.label);
      notify('success', `تم نقل "${target.label}" إلى سلة المحذوفات`);
      onClose();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر الحذف');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl w-full max-w-md p-5 space-y-4 shadow-xl">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-slate-900 dark:text-[#e6ede9]">تأكيد النقل إلى سلة المحذوفات</h3>
          <button onClick={onClose} className="text-slate-400 dark:text-[#738a82] hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer"><X className="w-5 h-5" /></button>
        </div>
        <p className="text-sm text-slate-600 dark:text-[#a8bcb4]">سيتم حذف <strong className="text-slate-900 dark:text-[#e6ede9]">{target.label}</strong> منطقياً مع إمكانية استعادته من سلة المحذوفات.</p>
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">سبب الحذف</label>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="أدخل سبب الحذف..."
            className="w-full bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-teal-500 outline-none"
          />
        </div>
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 text-sm border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer">إلغاء</button>
          <button
            disabled={busy}
            onClick={handleConfirm}
            className="px-4 py-2 text-sm bg-rose-600 text-white rounded-lg hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
          >
            {busy ? 'جاري الحذف...' : 'تأكيد الحذف'}
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================
// 1. PRODUCE ITEMS SCREEN
// ============================================================

export const ItemsScreen: React.FC = () => {
  const {
    produceItems,
    measureUnits,
    productUnitConversions,
    invoices,
    consignments,
    userProfile,
    activeOrgId,
    saveWithOfflineFallback,
    can,
    notify,
  } = useErp();
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<string>('ALL');
  const [editing, setEditing] = useState<ProduceItem | null>(null);
  const [newConv, setNewConv] = useState<{
    unitName: string;
    conversionFactor: number;
    barcode: string;
    isDefaultPurchaseUnit: boolean;
    isDefaultSalesUnit: boolean;
  }>({
    unitName: '',
    conversionFactor: 1,
    barcode: '',
    isDefaultPurchaseUnit: false,
    isDefaultSalesUnit: false,
  });
  const [delTarget, setDelTarget] = useState<{ col: string; id: string; label: string } | null>(null);
  const [importing, setImporting] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const usageMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const inv of invoices) {
      for (const l of inv.cashLines) map.set(l.item, (map.get(l.item) || 0) + 1);
      for (const l of inv.creditLines) map.set(l.item, (map.get(l.item) || 0) + 1);
    }
    for (const c of consignments) map.set(c.item, (map.get(c.item) || 0) + 1);
    return map;
  }, [invoices, consignments]);

  const filtered = produceItems.filter((it) => {
    if (catFilter !== 'ALL' && it.category !== catFilter) return false;
    if (
      search.trim() &&
      !it.name.includes(search.trim()) &&
      !it.code.includes(search.trim()) &&
      !(it.sku || '').includes(search.trim()) &&
      !(it.barcode || '').includes(search.trim())
    ) {
      return false;
    }
    return true;
  });

  const editingConversions = useMemo(() => {
    if (!editing) return [];
    return productUnitConversions.filter(
      (c) => !c.deletedAt && (c.productId === editing.id || (editing.name && c.productName === editing.name))
    );
  }, [editing, productUnitConversions]);

  const openNew = () => {
    const defUnit = measureUnits[0]?.name || 'كيلو';
    setEditing({
      id: generateId('itm'),
      code: `ITM-${String(produceItems.length + 1).padStart(3, '0')}`,
      sku: `SKU-${String(produceItems.length + 1).padStart(3, '0')}`,
      barcode: '',
      name: '',
      category: 'خضروات',
      productType: 'agricultural',
      valuationMethod: 'moving_avg',
      defaultUnit: defUnit,
      defaultPrice: 0,
      defaultPurchasePrice: 0,
      defaultSellingPrice: 0,
      minStock: 0,
      reorderPoint: 0,
      maxStock: 0,
      trackBatches: false,
      trackExpiry: false,
      sellByWeight: false,
      allowFractional: true,
      isSubjectToFees: false,
      notes: '',
      isActive: true,
      orgId: activeOrgId || ORG_ID,
      createdBy: userProfile?.uid || '',
    });
    setNewConv({
      unitName: measureUnits[1]?.name || defUnit,
      conversionFactor: 1,
      barcode: '',
      isDefaultPurchaseUnit: false,
      isDefaultSalesUnit: false,
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.name.trim()) return;
    try {
      const isNew = !produceItems.some((x) => x.id === editing.id);
      const scopedItem: ProduceItem = { ...editing, orgId: activeOrgId };
      const { savedOffline } = await saveWithOfflineFallback({
        onlineAction: () => saveMasterRecord('produce_items', scopedItem, isNew),
        offlineDraft: {
          idempotencyKey: `mst_produce_items_${scopedItem.id}`,
          orgId: activeOrgId,
          entityType: 'master',
          collectionName: 'produce_items',
          title: `صنف: ${scopedItem.name}`,
          payload: scopedItem,
          isNew,
          createdAt: new Date().toISOString(),
          syncStatus: 'pending',
        },
      });
      notify(
        savedOffline ? 'info' : 'success',
        savedOffline
          ? `تم حفظ الصنف "${scopedItem.name}" محلياً للمزامنة عند الاتصال.`
          : `تم حفظ الصنف "${scopedItem.name}"`
      );
      setEditing(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ الصنف');
    }
  };

  const handleAddUnitConversion = async () => {
    if (!editing || !editing.name.trim()) {
      notify('warning', 'أدخل اسم الصنف أولاً قبل إضافة وحدة تحويل.');
      return;
    }
    if (!newConv.unitName.trim() || Number(newConv.conversionFactor) <= 0) {
      notify('error', 'حدد وحدة التحويل ومعامل تحويل موجباً أكبر من صفر.');
      return;
    }
    try {
      const conv: ProductUnitConversion = {
        id: generateId('conv'),
        orgId: activeOrgId || ORG_ID,
        createdBy: userProfile?.uid || '',
        productId: editing.id,
        productName: editing.name.trim(),
        unitName: newConv.unitName.trim(),
        baseUnitName: editing.defaultUnit,
        name: `${editing.name.trim()} - ${newConv.unitName.trim()}`,
        conversionFactor: Number(newConv.conversionFactor),
        barcode: newConv.barcode.trim() || undefined,
        isDefaultPurchaseUnit: newConv.isDefaultPurchaseUnit,
        isDefaultSalesUnit: newConv.isDefaultSalesUnit,
        isActive: true,
      };
      await saveProductUnitConversion(conv, true);
      notify('success', `تمت إضافة وحدة التحويل (${conv.unitName} = ${conv.conversionFactor} ${conv.baseUnitName})`);
      setNewConv({
        unitName: '',
        conversionFactor: 1,
        barcode: '',
        isDefaultPurchaseUnit: false,
        isDefaultSalesUnit: false,
      });
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ وحدة التحويل');
    }
  };

  const handleExportItems = () => {
    exportToExcel(
      `بيانات_الأصناف_${new Date().toISOString().slice(0, 10)}.xlsx`,
      'الأصناف',
      ['الكود', 'اسم الصنف', 'التصنيف', 'الوحدة الافتراضية', 'السعر الاسترشادي', 'خاضع للرسوم', 'نشط', 'ملاحظات'],
      filtered.map((item) => [
        item.code,
        item.name,
        item.category,
        item.defaultUnit,
        item.defaultPrice,
        item.isSubjectToFees ? 'نعم' : 'لا',
        item.isActive ? 'نعم' : 'لا',
        item.notes || '',
      ])
    );
    notify('success', `تم تصدير ${filtered.length} صنف إلى ملف Excel`);
  };

  const handleDownloadItemsTemplate = () => {
    downloadExcelTemplate('نموذج_استيراد_الأصناف.xlsx', 'الأصناف', [
      { header: 'الكود', sample: 'ITM-010' },
      { header: 'اسم الصنف', sample: 'كوسة' },
      { header: 'التصنيف', sample: 'خضروات' },
      { header: 'الوحدة الافتراضية', sample: measureUnits[0]?.name || 'سلة' },
      { header: 'السعر الاسترشادي', sample: 4500 },
      { header: 'خاضع للرسوم', sample: 'نعم' },
      { header: 'نشط', sample: 'نعم' },
      { header: 'ملاحظات', sample: '' },
    ]);
    notify('success', 'تم تنزيل نموذج Excel للأصناف');
  };

  const handleImportItems = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const { rows } = await parseExcelFile(file);
      let imported = 0;
      let skipped = 0;
      let nextSeq = produceItems.length + 1;

      for (const row of rows) {
        const name = pickExcelField(row, ['اسم الصنف', 'الاسم', 'الصنف', 'name']).trim();
        if (!name) {
          skipped += 1;
          continue;
        }
        const rawCode = pickExcelField(row, ['الكود', 'الرمز', 'code']).trim();
        const existing = produceItems.find(
          (p) =>
            (rawCode && p.code.trim().toLowerCase() === rawCode.toLowerCase()) ||
            p.name.trim().toLowerCase() === name.toLowerCase()
        );
        const code = existing?.code || rawCode || `ITM-${String(nextSeq++).padStart(3, '0')}`;

        const rawCategory = pickExcelField(row, ['التصنيف', 'category']).trim();
        let category: ItemCategory = existing?.category || 'خضروات';
        if (rawCategory) {
          const matchedCat = ITEM_CATEGORIES.find((c) => c === rawCategory);
          if (!matchedCat) {
            skipped += 1;
            continue;
          }
          category = matchedCat;
        }

        const rawUnit = pickExcelField(row, ['الوحدة الافتراضية', 'الوحدة', 'defaultUnit', 'unit']).trim();
        const matchedUnit = rawUnit
          ? measureUnits.find(
              (u) => u.name.trim().toLowerCase() === rawUnit.toLowerCase() || u.code.trim().toLowerCase() === rawUnit.toLowerCase()
            )?.name || rawUnit
          : existing?.defaultUnit || measureUnits[0]?.name || 'سلة';

        const rawPrice = pickExcelField(row, ['السعر الاسترشادي', 'السعر', 'defaultPrice', 'price']).trim();
        const parsedPrice = rawPrice === '' ? existing?.defaultPrice || 0 : Number(rawPrice);
        if (Number.isNaN(parsedPrice) || parsedPrice < 0) {
          skipped += 1;
          continue;
        }

        const rawFees = pickExcelField(row, ['خاضع للرسوم', 'isSubjectToFees', 'fees']).trim();
        const isSubjectToFees = rawFees === '' ? Boolean(existing?.isSubjectToFees) : parseExcelBoolean(rawFees);

        const rawActive = pickExcelField(row, ['نشط', 'الحالة', 'isActive', 'active']).trim();
        let isActive = existing ? existing.isActive : true;
        if (rawActive !== '') {
          const lower = rawActive.toLowerCase();
          if (['0', 'false', 'no', 'لا', 'متوقف'].includes(lower)) isActive = false;
          else isActive = parseExcelBoolean(rawActive);
        }

        const notes = pickExcelField(row, ['ملاحظات', 'notes']) || existing?.notes || '';
        const scopedItem: ProduceItem = {
          id: existing?.id || generateId('itm'),
          code,
          name,
          category,
          defaultUnit: matchedUnit,
          defaultPrice: parsedPrice,
          isSubjectToFees,
          notes,
          isActive,
          orgId: activeOrgId || ORG_ID,
          createdBy: existing?.createdBy || userProfile?.uid || '',
        };
        const isNew = !existing;
        await saveWithOfflineFallback({
          onlineAction: () => saveMasterRecord('produce_items', scopedItem, isNew),
          offlineDraft: {
            idempotencyKey: `mst_produce_items_${scopedItem.id}`,
            orgId: activeOrgId,
            entityType: 'master',
            collectionName: 'produce_items',
            title: `صنف: ${scopedItem.name}`,
            payload: scopedItem,
            isNew,
            createdAt: new Date().toISOString(),
            syncStatus: 'pending',
          },
        });
        imported += 1;
      }

      notify(
        imported > 0 ? 'success' : 'warning',
        `تم استيراد ${imported} صنف${skipped > 0 ? ` وتجاهل ${skipped} صف لعدم اكتمال أو صحة البيانات` : ''}.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر قراءة ملف الإكسل');
    } finally {
      setImporting(false);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 dark:text-[#738a82] absolute right-3 top-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث باسم الصنف أو الكود..."
              className="w-full pr-9 pl-3 py-2 text-sm bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg focus:ring-2 focus:ring-teal-500 outline-none"
            />
          </div>
          <div className="w-44">
            <SearchableSelect
              value={catFilter}
              onChange={(val) => setCatFilter(val)}
              ariaLabel="تصفية حسب التصنيف"
              options={[
                { value: 'ALL', label: 'جميع التصنيفات' },
                ...ITEM_CATEGORIES.map((c) => ({ value: c, label: c })),
              ]}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportItems}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] text-xs font-medium rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            تصدير Excel
          </button>
          {can('create') && (
            <>
              <button
                type="button"
                onClick={handleDownloadItemsTemplate}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] text-xs font-medium rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                نموذج Excel
              </button>
              <button
                type="button"
                disabled={importing}
                onClick={() => importInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-teal-600/40 text-teal-700 dark:text-emerald-300 bg-teal-50/70 dark:bg-emerald-950/30 text-xs font-medium rounded-lg hover:bg-teal-100/70 dark:hover:bg-emerald-950/50 cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                {importing ? 'جاري الاستيراد...' : 'استيراد Excel'}
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleImportItems}
                className="hidden"
              />
              <button
                onClick={openNew}
                className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 text-white text-sm font-medium rounded-lg hover:bg-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                صنف زراعي جديد
              </button>
            </>
          )}
        </div>
      </div>

      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
            <tr>
              <th className="px-4 py-3 text-right font-semibold">الكود / SKU</th>
              <th className="px-4 py-3 text-right font-semibold">اسم الصنف</th>
              <th className="px-4 py-3 text-right font-semibold">التصنيف والنوع</th>
              <th className="px-4 py-3 text-right font-semibold">الوحدة الأساسية</th>
              <th className="px-4 py-3 text-left font-semibold">شراء / بيع تجاري</th>
              <th className="px-4 py-3 text-center font-semibold">حدود المخزون</th>
              <th className="px-4 py-3 text-center font-semibold">خاضع للرسوم</th>
              <th className="px-4 py-3 text-center font-semibold">الحالة</th>
              <th className="px-4 py-3 text-center font-semibold">إجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-[#22342f] tabular-nums">
            {filtered.map((item) => {
              const uses = usageMap.get(item.name) || 0;
              return (
                <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                  <td className="px-4 py-3 font-mono text-xs text-slate-500 dark:text-[#8fa59d]">
                    <div>{item.code}</div>
                    {item.sku && <div className="text-[10px] text-slate-400">{item.sku}</div>}
                  </td>
                  <td className="px-4 py-3 font-semibold text-slate-900 dark:text-[#e6ede9]">
                    <div className="flex items-center gap-2">
                      <Sprout className="w-4 h-4 text-teal-600 dark:text-emerald-400 shrink-0" />
                      <span>{item.name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-[#a8bcb4]">
                    <div>{item.category}</div>
                    <div className="text-[11px] text-slate-400">
                      {PRODUCT_TYPE_LABELS[item.productType || 'agricultural']}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-700 dark:text-[#c7d5cf]">{item.defaultUnit}</td>
                  <td className="px-4 py-3 text-left text-xs font-medium">
                    <div>ش: {formatNum(item.defaultPurchasePrice || 0)}</div>
                    <div className="text-teal-700 dark:text-emerald-400">
                      ب: {formatNum(item.defaultSellingPrice || item.defaultPrice)}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-center text-[11px] text-slate-500">
                    {item.minStock || item.reorderPoint
                      ? `أدنى ${item.minStock || 0} / طلب ${item.reorderPoint || 0}`
                      : '—'}
                  </td>
                  <td className="px-4 py-3 text-center">
                    {item.isSubjectToFees ? (
                      <span className="inline-block px-2 py-0.5 text-[11px] font-medium rounded bg-teal-50 dark:bg-emerald-950/50 text-teal-700 dark:text-emerald-300 border border-teal-200 dark:border-emerald-800/60">
                        خاضع للرسوم
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400 dark:text-[#738a82]">غير خاضع</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <span className={item.isActive ? 'text-emerald-700 dark:text-emerald-400 font-medium' : 'text-slate-400 dark:text-[#738a82]'}>
                      {item.isActive ? 'نشط' : 'متوقف'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <div className="inline-flex items-center gap-2">
                      {can('update') && (
                        <button onClick={() => setEditing(item)} className="text-slate-600 dark:text-[#a8bcb4] hover:text-teal-700 dark:hover:text-emerald-300 cursor-pointer" title="تعديل">
                          <Edit3 className="w-4 h-4" />
                        </button>
                      )}
                      {can('delete') && uses === 0 && (
                        <button
                          onClick={() => setDelTarget({ col: 'produce_items', id: item.id, label: item.name })}
                          className="text-slate-500 dark:text-[#8fa59d] hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                          title="حذف"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-10 text-center text-slate-400 dark:text-[#738a82]">لا توجد أصناف مطابقة للبحث</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl w-full max-w-3xl p-5 space-y-4 shadow-xl max-h-[92vh] overflow-y-auto text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">بيانات الصنف الزراعي والتجاري ووحدات التحويل</h3>
              <button type="button" onClick={() => setEditing(null)} className="text-slate-400 dark:text-[#738a82] hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">الكود</label>
                <input required value={editing.code} onChange={(e) => setEditing({ ...editing, code: e.target.value })} className="w-full bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg px-3 py-2 font-mono" />
              </div>
              <div className="col-span-2 sm:col-span-2">
                <label className="block font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">اسم الصنف</label>
                <input required value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className="w-full bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg px-3 py-2" />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">SKU</label>
                <input value={editing.sku || ''} onChange={(e) => setEditing({ ...editing, sku: e.target.value })} className="w-full bg-paper border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 font-mono" />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">الباركود</label>
                <input value={editing.barcode || ''} onChange={(e) => setEditing({ ...editing, barcode: e.target.value })} className="w-full bg-paper border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 font-mono" />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">التصنيف</label>
                <SearchableSelect
                  variant="compact"
                  value={editing.category}
                  onChange={(val) => setEditing({ ...editing, category: val as ItemCategory })}
                  ariaLabel="التصنيف"
                  options={ITEM_CATEGORIES.map((c) => ({ value: c, label: c }))}
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">نوع النشاط</label>
                <SearchableSelect
                  variant="compact"
                  value={editing.productType || 'agricultural'}
                  onChange={(val) => setEditing({ ...editing, productType: val as ProductType })}
                  ariaLabel="نوع النشاط"
                  options={(Object.entries(PRODUCT_TYPE_LABELS) as [ProductType, string][]).map(([k, v]) => ({ value: k, label: v }))}
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">سياسة التقييم</label>
                <SearchableSelect
                  variant="compact"
                  value={editing.valuationMethod || 'moving_avg'}
                  onChange={(val) => setEditing({ ...editing, valuationMethod: val as InventoryValuationMethod })}
                  ariaLabel="سياسة التقييم"
                  options={[
                    { value: 'moving_avg', label: 'المتوسط المرجح المتحرك' },
                    { value: 'fifo', label: 'الوارد أولاً صادر أولاً (FIFO)' },
                  ]}
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">الوحدة الأساسية</label>
                <SearchableSelect
                  variant="compact"
                  value={editing.defaultUnit}
                  onChange={(val) => setEditing({ ...editing, defaultUnit: val })}
                  ariaLabel="الوحدة الأساسية"
                  options={[
                    ...measureUnits.map((u) => ({
                      value: u.name,
                      label: u.symbol ? `${u.name} (${u.symbol})` : u.name,
                      subLabel: u.approxKg ? `${u.approxKg} كجم تقريباً` : undefined,
                    })),
                    ...(editing.defaultUnit && !measureUnits.some((u) => u.name === editing.defaultUnit)
                      ? [{ value: editing.defaultUnit, label: editing.defaultUnit }]
                      : []),
                  ]}
                />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">السعر الاسترشادي</label>
                <input type="number" min={0} step="any" value={editing.defaultPrice} onChange={(e) => setEditing({ ...editing, defaultPrice: Number(e.target.value) })} className="w-full bg-paper border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 tabular-nums" />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">سعر الشراء التجاري</label>
                <input type="number" min={0} step="any" value={editing.defaultPurchasePrice || 0} onChange={(e) => setEditing({ ...editing, defaultPurchasePrice: Number(e.target.value) })} className="w-full bg-paper border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 tabular-nums" />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">سعر البيع التجاري</label>
                <input type="number" min={0} step="any" value={editing.defaultSellingPrice || 0} onChange={(e) => setEditing({ ...editing, defaultSellingPrice: Number(e.target.value) })} className="w-full bg-paper border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 tabular-nums" />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">الحد الأدنى للمخزون</label>
                <input type="number" min={0} step="any" value={editing.minStock || 0} onChange={(e) => setEditing({ ...editing, minStock: Number(e.target.value) })} className="w-full bg-paper border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 tabular-nums" />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">نقطة إعادة الطلب</label>
                <input type="number" min={0} step="any" value={editing.reorderPoint || 0} onChange={(e) => setEditing({ ...editing, reorderPoint: Number(e.target.value) })} className="w-full bg-paper border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 tabular-nums" />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">الحد الأقصى للمخزون</label>
                <input type="number" min={0} step="any" value={editing.maxStock || 0} onChange={(e) => setEditing({ ...editing, maxStock: Number(e.target.value) })} className="w-full bg-paper border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 tabular-nums" />
              </div>
              <div>
                <label className="block font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">ملاحظات</label>
                <input value={editing.notes} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} className="w-full bg-paper border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2" />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 p-3 rounded-lg bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934]">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={editing.isActive} onChange={(e) => setEditing({ ...editing, isActive: e.target.checked })} className="rounded text-teal-700" />
                <span>صنف نشط</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={Boolean(editing.isSubjectToFees)} onChange={(e) => setEditing({ ...editing, isSubjectToFees: e.target.checked })} className="rounded text-teal-700" />
                <span>خاضع للرسوم</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={Boolean(editing.trackBatches)} onChange={(e) => setEditing({ ...editing, trackBatches: e.target.checked })} className="rounded text-teal-700" />
                <span>تتبع الدفعات</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={Boolean(editing.trackExpiry)} onChange={(e) => setEditing({ ...editing, trackExpiry: e.target.checked })} className="rounded text-teal-700" />
                <span>تتبع الصلاحية</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={Boolean(editing.sellByWeight)} onChange={(e) => setEditing({ ...editing, sellByWeight: e.target.checked })} className="rounded text-teal-700" />
                <span>بيع بالوزن</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={editing.allowFractional !== false} onChange={(e) => setEditing({ ...editing, allowFractional: e.target.checked })} className="rounded text-teal-700" />
                <span>السماح بالكسور</span>
              </label>
            </div>

            {/* Inline Multi-Unit Conversions Manager */}
            <div className="border border-slate-200 dark:border-[#263934] rounded-lg p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800 dark:text-[#e6ede9]">
                  وحدات التحويل للصنف (مقارنة بالوحدة الأساسية: {editing.defaultUnit})
                </span>
                <span className="text-[11px] text-slate-500">{editingConversions.length} وحدة تحويل معرفة</span>
              </div>

              {editingConversions.length > 0 && (
                <div className="divide-y divide-slate-100 dark:divide-[#22342f] border border-slate-200 dark:border-[#263934] rounded-lg">
                  {editingConversions.map((conv) => (
                    <div key={conv.id} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 tabular-nums">
                      <div>
                        <span className="font-semibold text-slate-900 dark:text-[#e6ede9]">{conv.unitName}</span>
                        <span className="text-slate-500 mx-1.5">=</span>
                        <span className="font-bold text-teal-700 dark:text-emerald-400">
                          {formatNum(conv.conversionFactor)} {conv.baseUnitName}
                        </span>
                        {conv.barcode && <span className="mr-2 font-mono text-[11px] text-slate-400">[{conv.barcode}]</span>}
                      </div>
                      <div className="flex items-center gap-2 text-[11px]">
                        {conv.isDefaultPurchaseUnit && <span className="text-teal-700 dark:text-emerald-300 font-semibold">شراء افتراضي</span>}
                        {conv.isDefaultSalesUnit && <span className="text-amber-700 dark:text-amber-300 font-semibold">بيع افتراضي</span>}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">الوحدة التجارية</label>
                  <SearchableSelect
                    variant="compact"
                    value={newConv.unitName}
                    onChange={(val) => setNewConv({ ...newConv, unitName: val })}
                    placeholder="اختر وحدة..."
                    options={measureUnits.map((u) => ({ value: u.name, label: u.name }))}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">تساوي كم ({editing.defaultUnit})؟</label>
                  <input
                    type="number"
                    min={0.0001}
                    step="any"
                    value={newConv.conversionFactor}
                    onChange={(e) => setNewConv({ ...newConv, conversionFactor: Number(e.target.value) })}
                    className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-[#324942] rounded-lg bg-paper tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">باركود الوحدة</label>
                  <input
                    value={newConv.barcode}
                    onChange={(e) => setNewConv({ ...newConv, barcode: e.target.value })}
                    placeholder="اختياري"
                    className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-[#324942] rounded-lg bg-paper font-mono"
                  />
                </div>
                <div className="flex flex-col gap-1 text-[11px]">
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newConv.isDefaultPurchaseUnit}
                      onChange={(e) => setNewConv({ ...newConv, isDefaultPurchaseUnit: e.target.checked })}
                    />
                    شراء افتراضي
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newConv.isDefaultSalesUnit}
                      onChange={(e) => setNewConv({ ...newConv, isDefaultSalesUnit: e.target.checked })}
                    />
                    بيع افتراضي
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => void handleAddUnitConversion()}
                  className="px-3 py-1.5 bg-slate-800 dark:bg-teal-700 text-white rounded-lg hover:bg-slate-700 cursor-pointer font-semibold"
                >
                  + ربط وحدة
                </button>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-[#263934]">
              <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer">إلغاء</button>
              <button type="submit" className="px-5 py-2 font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer">حفظ الصنف</button>
            </div>
          </form>
        </div>
      )}

      <DeletePrompt target={delTarget} onClose={() => setDelTarget(null)} />
    </div>
  );
};

// ============================================================
// 2. MEASURE UNITS SCREEN
// ============================================================

export const UnitsScreen: React.FC = () => {
  const { measureUnits, invoices, userProfile, activeOrgId, saveWithOfflineFallback, can, notify } = useErp();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<MeasureUnit | null>(null);
  const [delTarget, setDelTarget] = useState<{ col: string; id: string; label: string } | null>(null);

  const filtered = measureUnits.filter(
    (u) => !search.trim() || u.name.includes(search.trim()) || u.code.includes(search.trim())
  );

  const openNew = () => {
    setEditing({
      id: generateId('unt'),
      code: `U-${String(measureUnits.length + 1).padStart(2, '0')}`,
      name: '',
      symbol: '',
      approxKg: 10,
      notes: '',
      orgId: activeOrgId || ORG_ID,
      createdBy: userProfile?.uid || '',
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.name.trim()) return;
    try {
      const isNew = !measureUnits.some((x) => x.id === editing.id);
      const scopedUnit: MeasureUnit = { ...editing, orgId: activeOrgId };
      const { savedOffline } = await saveWithOfflineFallback({
        onlineAction: () => saveMasterRecord('measure_units', scopedUnit, isNew),
        offlineDraft: {
          idempotencyKey: `mst_measure_units_${scopedUnit.id}`,
          orgId: activeOrgId,
          entityType: 'master',
          collectionName: 'measure_units',
          title: `وحدة: ${scopedUnit.name}`,
          payload: scopedUnit,
          isNew,
          createdAt: new Date().toISOString(),
          syncStatus: 'pending',
        },
      });
      notify(
        savedOffline ? 'info' : 'success',
        savedOffline
          ? `تم حفظ الوحدة "${scopedUnit.name}" محلياً للمزامنة عند الاتصال.`
          : `تم حفظ الوحدة "${scopedUnit.name}"`
      );
      setEditing(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ وحدة القياس');
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 dark:text-[#738a82] absolute right-3 top-2.5" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث باسم الوحدة..." className="w-full pr-9 pl-3 py-2 text-sm border border-slate-300 dark:border-[#324942] rounded-lg bg-paper text-slate-900 dark:text-[#e6ede9] outline-none focus:ring-2 focus:ring-teal-500" />
        </div>
        {can('create') && (
          <button onClick={openNew} className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 text-white text-sm font-medium rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0">
            <Plus className="w-4 h-4" />
            وحدة قياس جديدة
          </button>
        )}
      </div>

      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
            <tr>
              <th className="px-4 py-3 text-right font-semibold">الكود</th>
              <th className="px-4 py-3 text-right font-semibold">اسم الوحدة</th>
              <th className="px-4 py-3 text-center font-semibold">الرمز</th>
              <th className="px-4 py-3 text-left font-semibold">الوزن التقريبي (كجم)</th>
              <th className="px-4 py-3 text-center font-semibold">الفواتير المرتبطة</th>
              <th className="px-4 py-3 text-left font-semibold">إجمالي الكميات المسجلة</th>
              <th className="px-4 py-3 text-right font-semibold">ملاحظات</th>
              <th className="px-4 py-3 text-center font-semibold">إجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-[#22342f] tabular-nums">
            {filtered.map((u) => {
              const matchingInvs = invoices.filter((i) => !i.deletedAt && i.status !== 'cancelled' && i.status !== 'reversed' && i.unit === u.name);
              const uses = matchingInvs.length;
              const totalQty = matchingInvs.reduce(
                (s, i) => s + i.cashLines.reduce((a, l) => a + (Number(l.qty) || 0), 0) + i.creditLines.reduce((a, l) => a + (Number(l.qty) || 0), 0),
                0
              );
              return (
                <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]/70">
                  <td className="px-4 py-3 font-mono text-xs text-slate-500 dark:text-[#8fa59d]">{u.code}</td>
                  <td className="px-4 py-3 font-semibold text-slate-900 dark:text-[#e6ede9] flex items-center gap-2"><Tag className="w-4 h-4 text-teal-600 dark:text-emerald-400" />{u.name}</td>
                  <td className="px-4 py-3 text-center font-medium text-slate-800 dark:text-[#dce5e0]">{u.symbol}</td>
                  <td className="px-4 py-3 text-left text-slate-700 dark:text-[#c7d5cf]">{formatNum(u.approxKg)} كجم</td>
                  <td className="px-4 py-3 text-center text-slate-700 dark:text-[#c7d5cf]">{uses}</td>
                  <td className="px-4 py-3 text-left font-semibold text-teal-800 dark:text-emerald-300">{formatNum(totalQty)}</td>
                  <td className="px-4 py-3 text-slate-600 dark:text-[#a8bcb4]">{u.notes || '-'}</td>
                  <td className="px-4 py-3 text-center">
                    <div className="inline-flex items-center gap-2">
                      {can('update') && (
                        <button onClick={() => setEditing(u)} className="text-slate-600 dark:text-[#a8bcb4] hover:text-teal-700 dark:hover:text-emerald-400 cursor-pointer"><Edit3 className="w-4 h-4" /></button>
                      )}
                      {can('delete') && uses === 0 && (
                        <button onClick={() => setDelTarget({ col: 'measure_units', id: u.id, label: u.name })} className="text-slate-500 dark:text-[#8fa59d] hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl shadow-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="font-bold text-slate-900 dark:text-[#e6ede9]">بيانات وحدة القياس</h3>
              <button type="button" onClick={() => setEditing(null)} className="text-slate-400 dark:text-[#8fa59d] hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">الكود</label>
                <input required value={editing.code} onChange={(e) => setEditing({ ...editing, code: e.target.value })} className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm bg-paper text-slate-900 dark:text-[#e6ede9]" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">اسم الوحدة</label>
                <input required value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm bg-paper text-slate-900 dark:text-[#e6ede9]" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">الرمز</label>
                <input required value={editing.symbol} onChange={(e) => setEditing({ ...editing, symbol: e.target.value })} className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm bg-paper text-slate-900 dark:text-[#e6ede9]" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">الوزن التقريبي (كجم)</label>
                <input type="number" min={0} step="0.5" value={editing.approxKg} onChange={(e) => setEditing({ ...editing, approxKg: Number(e.target.value) })} className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm tabular-nums bg-paper text-slate-900 dark:text-[#e6ede9]" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">ملاحظات</label>
              <input value={editing.notes} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm bg-paper text-slate-900 dark:text-[#e6ede9]" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 text-sm border border-slate-300 dark:border-[#324942] rounded-lg text-slate-700 dark:text-[#c7d5cf] hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer">إلغاء</button>
              <button type="submit" className="px-5 py-2 text-sm bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer">حفظ</button>
            </div>
          </form>
        </div>
      )}

      <DeletePrompt target={delTarget} onClose={() => setDelTarget(null)} />
    </div>
  );
};

// ============================================================
// 3. CURRENCIES & EXCHANGE RATE HISTORY SCREEN
// ============================================================

export const CurrenciesScreen: React.FC = () => {
  const { currencies, exchangeRateLogs, userProfile, activeOrgId, saveWithOfflineFallback, can, notify } = useErp();
  const [editing, setEditing] = useState<{ cur: Currency; prevRate: number | null } | null>(null);
  const [delTarget, setDelTarget] = useState<{ col: string; id: string; label: string } | null>(null);

  const openNew = () => {
    setEditing({
      prevRate: null,
      cur: {
        id: generateId('cur'),
        code: '',
        name: '',
        symbol: '',
        fractionName: 'هللة / فلس',
        exchangeRate: 1,
        isDefault: false,
        isActive: true,
        orgId: activeOrgId || ORG_ID,
        createdBy: userProfile?.uid || '',
      },
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    try {
      const isNew = !currencies.some((c) => c.id === editing.cur.id);
      const scopedCur: Currency = { ...editing.cur, orgId: activeOrgId };
      const { savedOffline } = await saveWithOfflineFallback({
        onlineAction: () => saveCurrencyWithHistory(scopedCur, editing.prevRate, currencies),
        offlineDraft: {
          idempotencyKey: `mst_currencies_${scopedCur.id}`,
          orgId: activeOrgId,
          entityType: 'master',
          collectionName: 'currencies',
          title: `عملة: ${scopedCur.name} (${scopedCur.code})`,
          payload: scopedCur,
          isNew,
          createdAt: new Date().toISOString(),
          syncStatus: 'pending',
        },
      });
      notify(
        savedOffline ? 'info' : 'success',
        savedOffline
          ? `تم حفظ العملة ${scopedCur.name} (${scopedCur.code}) محلياً للمزامنة عند الاتصال.`
          : `تم حفظ العملة ${scopedCur.name} (${scopedCur.code})`
      );
      setEditing(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ العملة');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 flex items-center justify-between">
        <div>
          <h2 className="font-bold text-slate-900 dark:text-[#e6ede9]">العملات المعتمدة وأسعار الصرف</h2>
          <p className="text-xs text-slate-500 dark:text-[#8fa59d] mt-0.5">يتم حفظ الأسعار التاريخية في المستندات السابقة عند تحديث أي سعر صرف</p>
        </div>
        {can('create') && (
          <button onClick={openNew} className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 text-white text-sm font-medium rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0">
            <Plus className="w-4 h-4" />
            إضافة عملة
          </button>
        )}
      </div>

      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
            <tr>
              <th className="px-4 py-3 text-right font-semibold">الرمز</th>
              <th className="px-4 py-3 text-right font-semibold">اسم العملة</th>
              <th className="px-4 py-3 text-center font-semibold">الاختصار</th>
              <th className="px-4 py-3 text-right font-semibold">الجزء الكسري</th>
              <th className="px-4 py-3 text-left font-semibold">سعر الصرف للأساس</th>
              <th className="px-4 py-3 text-center font-semibold">افتراضية</th>
              <th className="px-4 py-3 text-center font-semibold">الحالة</th>
              <th className="px-4 py-3 text-center font-semibold">إجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-[#22342f] tabular-nums">
            {currencies.map((c) => (
              <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]/70">
                <td className="px-4 py-3 font-mono font-bold text-slate-900 dark:text-[#e6ede9] flex items-center gap-2">
                  <Coins className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  {c.code}
                </td>
                <td className="px-4 py-3 font-medium text-slate-800 dark:text-[#dce5e0]">{c.name}</td>
                <td className="px-4 py-3 text-center text-slate-700 dark:text-[#c7d5cf]">{c.symbol}</td>
                <td className="px-4 py-3 text-slate-600 dark:text-[#a8bcb4]">{c.fractionName}</td>
                <td className="px-4 py-3 text-left font-bold text-teal-800 dark:text-emerald-300">{formatNum(c.exchangeRate)}</td>
                <td className="px-4 py-3 text-center">
                  {c.isDefault ? <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 inline" /> : '—'}
                </td>
                <td className="px-4 py-3 text-center text-slate-700 dark:text-[#c7d5cf]">{c.isActive ? 'نشطة' : 'معطلة'}</td>
                <td className="px-4 py-3 text-center">
                  <div className="inline-flex items-center gap-2">
                    {can('update') && (
                      <button onClick={() => setEditing({ cur: c, prevRate: c.exchangeRate })} className="text-slate-600 dark:text-[#a8bcb4] hover:text-teal-700 dark:hover:text-emerald-400 cursor-pointer"><Edit3 className="w-4 h-4" /></button>
                    )}
                    {can('delete') && !c.isDefault && (
                      <button onClick={() => setDelTarget({ col: 'currencies', id: c.id, label: c.name })} className="text-slate-500 dark:text-[#8fa59d] hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Exchange Rate Historical Log */}
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-[#e6ede9] text-sm">
          <History className="w-4 h-4 text-teal-700 dark:text-emerald-400" />
          سجل تغيرات أسعار الصرف التاريخي
        </div>
        <table className="w-full text-xs">
          <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
            <tr>
              <th className="px-3 py-2 text-right">العملة</th>
              <th className="px-3 py-2 text-left">السعر السابق</th>
              <th className="px-3 py-2 text-left">السعر الجديد</th>
              <th className="px-3 py-2 text-center">تاريخ السريان</th>
              <th className="px-3 py-2 text-right">ملاحظات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-[#22342f] tabular-nums">
            {exchangeRateLogs.map((log) => (
              <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]/50">
                <td className="px-3 py-2 font-mono font-bold text-slate-900 dark:text-[#e6ede9]">{log.currencyCode}</td>
                <td className="px-3 py-2 text-left text-slate-500 dark:text-[#8fa59d]">{formatNum(log.previousRate)}</td>
                <td className="px-3 py-2 text-left font-bold text-teal-800 dark:text-emerald-300">{formatNum(log.newRate)}</td>
                <td className="px-3 py-2 text-center text-slate-700 dark:text-[#c7d5cf]">{formatDateSlash(log.effectiveDate)}</td>
                <td className="px-3 py-2 text-slate-600 dark:text-[#a8bcb4]">{log.notes}</td>
              </tr>
            ))}
            {exchangeRateLogs.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-slate-400 dark:text-[#738a82]">لم تسجل تعديلات على أسعار الصرف بعد</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl shadow-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="font-bold text-slate-900 dark:text-[#e6ede9]">تعديل / إضافة عملة</h3>
              <button type="button" onClick={() => setEditing(null)} className="text-slate-400 dark:text-[#8fa59d] hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">الرمز القياسي (ISO)</label>
                <input required maxLength={6} value={editing.cur.code} onChange={(e) => setEditing({ ...editing, cur: { ...editing.cur, code: e.target.value.toUpperCase() } })} className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm font-mono bg-paper text-slate-900 dark:text-[#e6ede9]" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">اسم العملة</label>
                <input required value={editing.cur.name} onChange={(e) => setEditing({ ...editing, cur: { ...editing.cur, name: e.target.value } })} className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm bg-paper text-slate-900 dark:text-[#e6ede9]" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">الاختصار</label>
                <input required value={editing.cur.symbol} onChange={(e) => setEditing({ ...editing, cur: { ...editing.cur, symbol: e.target.value } })} className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm bg-paper text-slate-900 dark:text-[#e6ede9]" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">اسم الكسر</label>
                <input value={editing.cur.fractionName} onChange={(e) => setEditing({ ...editing, cur: { ...editing.cur, fractionName: e.target.value } })} className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm bg-paper text-slate-900 dark:text-[#e6ede9]" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-[#a8bcb4] mb-1">سعر الصرف</label>
                <input type="number" step="0.01" min={0.01} required value={editing.cur.exchangeRate} onChange={(e) => setEditing({ ...editing, cur: { ...editing.cur, exchangeRate: Number(e.target.value) } })} className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm tabular-nums bg-paper text-slate-900 dark:text-[#e6ede9]" />
              </div>
              <div className="flex flex-col justify-end gap-2 pb-1 text-slate-700 dark:text-[#c7d5cf]">
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                  <input type="checkbox" checked={editing.cur.isDefault} onChange={(e) => setEditing({ ...editing, cur: { ...editing.cur, isDefault: e.target.checked } })} />
                  <span>عملة الأساس الافتراضية</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                  <input type="checkbox" checked={editing.cur.isActive} onChange={(e) => setEditing({ ...editing, cur: { ...editing.cur, isActive: e.target.checked } })} />
                  <span>مفعلة</span>
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 text-sm border border-slate-300 dark:border-[#324942] rounded-lg text-slate-700 dark:text-[#c7d5cf] hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer">إلغاء</button>
              <button type="submit" className="px-5 py-2 text-sm bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer">حفظ وتحديث السجل</button>
            </div>
          </form>
        </div>
      )}

      <DeletePrompt target={delTarget} onClose={() => setDelTarget(null)} />
    </div>
  );
};

// ============================================================
// 4. SUPPLIER GROUPS SCREEN
// ============================================================

export const SupplierGroupsScreen: React.FC = () => {
  const { supplierGroups, farmers, setActiveTab, userProfile, activeOrgId, saveWithOfflineFallback, can, notify } = useErp();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<SupplierGroup | null>(null);
  const [delTarget, setDelTarget] = useState<{ col: string; id: string; label: string } | null>(null);

  const filteredGroups = supplierGroups.filter(
    (g) => !search.trim() || g.name.includes(search.trim()) || g.code.includes(search.trim()) || (g.region || '').includes(search.trim())
  );

  const openNew = () => {
    setEditing({
      id: generateId('sg'),
      code: `SG-${String(supplierGroups.length + 1).padStart(2, '0')}`,
      name: '',
      defaultCommissionRate: 5,
      region: '',
      notes: '',
      isActive: true,
      orgId: activeOrgId || ORG_ID,
      createdBy: userProfile?.uid || '',
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    try {
      const isNew = !supplierGroups.some((g) => g.id === editing.id);
      const scopedGroup: SupplierGroup = { ...editing, orgId: activeOrgId };
      const { savedOffline } = await saveWithOfflineFallback({
        onlineAction: () => saveMasterRecord('supplier_groups', scopedGroup, isNew),
        offlineDraft: {
          idempotencyKey: `mst_supplier_groups_${scopedGroup.id}`,
          orgId: activeOrgId,
          entityType: 'master',
          collectionName: 'supplier_groups',
          title: `مجموعة موردين: ${scopedGroup.name}`,
          payload: scopedGroup,
          isNew,
          createdAt: new Date().toISOString(),
          syncStatus: 'pending',
        },
      });
      notify(
        savedOffline ? 'info' : 'success',
        savedOffline
          ? `تم حفظ مجموعة الموردين "${scopedGroup.name}" محلياً للمزامنة عند الاتصال.`
          : `تم حفظ مجموعة الموردين "${scopedGroup.name}"`
      );
      setEditing(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ مجموعة الموردين');
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-bold text-slate-900 dark:text-[#e6ede9]">مجموعات المزارعين والموردين</h2>
          <p className="text-xs text-slate-500 dark:text-[#8fa59d] mt-0.5">تحدد نسبة العمولة الافتراضية والمنطقة الجغرافية لكل مجموعة موردين</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 dark:text-[#738a82] absolute right-3 top-2.5" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث..." className="pr-9 pl-3 py-1.5 text-xs border border-slate-300 dark:border-[#324942] rounded-lg bg-paper text-slate-900 dark:text-[#e6ede9]" />
          </div>
          {can('create') && (
            <button onClick={openNew} className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 text-white text-sm font-medium rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0">
              <Plus className="w-4 h-4" />
              مجموعة موردين جديدة
            </button>
          )}
        </div>
      </div>

      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
            <tr>
              <th className="px-4 py-3 text-right">الكود</th>
              <th className="px-4 py-3 text-right">اسم المجموعة</th>
              <th className="px-4 py-3 text-right">المنطقة</th>
              <th className="px-4 py-3 text-center">العمولة الافتراضية %</th>
              <th className="px-4 py-3 text-center">عدد المزارعين</th>
              <th className="px-4 py-3 text-center">إجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-[#22342f] tabular-nums">
            {filteredGroups.map((g) => {
              const count = farmers.filter((f) => f.groupId === g.id).length;
              return (
                <tr key={g.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]/70">
                  <td className="px-4 py-3 font-mono text-xs text-slate-500 dark:text-[#8fa59d]">{g.code}</td>
                  <td className="px-4 py-3 font-semibold text-slate-900 dark:text-[#e6ede9] flex items-center gap-2"><Layers className="w-4 h-4 text-teal-600 dark:text-emerald-400" />{g.name}</td>
                  <td className="px-4 py-3 text-slate-600 dark:text-[#a8bcb4]">{g.region || '-'}</td>
                  <td className="px-4 py-3 text-center font-bold text-teal-800 dark:text-emerald-300">{g.defaultCommissionRate}%</td>
                  <td className="px-4 py-3 text-center text-slate-700 dark:text-[#c7d5cf]">
                    <div className="inline-flex items-center gap-2">
                      <span>{count}</span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('parties')}
                        className="text-xs text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        عرض الموردين
                      </button>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <div className="inline-flex items-center gap-2">
                      {can('update') && <button onClick={() => setEditing(g)} className="text-slate-600 dark:text-[#a8bcb4] hover:text-teal-700 dark:hover:text-emerald-400 cursor-pointer"><Edit3 className="w-4 h-4" /></button>}
                      {can('delete') && count === 0 && (
                        <button onClick={() => setDelTarget({ col: 'supplier_groups', id: g.id, label: g.name })} className="text-slate-500 dark:text-[#8fa59d] hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl shadow-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="font-bold text-slate-900 dark:text-[#e6ede9]">مجموعة موردين</h3>
              <button type="button" onClick={() => setEditing(null)} className="text-slate-400 dark:text-[#8fa59d] hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">الكود</label>
                <input required value={editing.code} onChange={(e) => setEditing({ ...editing, code: e.target.value })} className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm bg-paper text-slate-900 dark:text-[#e6ede9]" />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">اسم المجموعة</label>
                <input required value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm bg-paper text-slate-900 dark:text-[#e6ede9]" />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">المنطقة</label>
                <input value={editing.region} onChange={(e) => setEditing({ ...editing, region: e.target.value })} className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm bg-paper text-slate-900 dark:text-[#e6ede9]" />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">نسبة العمولة %</label>
                <input type="number" step="0.5" min={0} value={editing.defaultCommissionRate} onChange={(e) => setEditing({ ...editing, defaultCommissionRate: Number(e.target.value) })} className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm tabular-nums bg-paper text-slate-900 dark:text-[#e6ede9]" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 text-sm border border-slate-300 dark:border-[#324942] rounded-lg text-slate-700 dark:text-[#c7d5cf] hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer">إلغاء</button>
              <button type="submit" className="px-5 py-2 text-sm bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer">حفظ</button>
            </div>
          </form>
        </div>
      )}

      <DeletePrompt target={delTarget} onClose={() => setDelTarget(null)} />
    </div>
  );
};

// ============================================================
// 5. CUSTOMER GROUPS SCREEN
// ============================================================

export const CustomerGroupsScreen: React.FC = () => {
  const { customerGroups, customers, invoices, userProfile, activeOrgId, saveWithOfflineFallback, can, notify } = useErp();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<CustomerGroup | null>(null);
  const [delTarget, setDelTarget] = useState<{ col: string; id: string; label: string } | null>(null);

  const filteredGroups = customerGroups.filter(
    (g) => !search.trim() || g.name.includes(search.trim()) || g.code.includes(search.trim())
  );

  const openNew = () => {
    setEditing({
      id: generateId('cg'),
      code: `CG-${String(customerGroups.length + 1).padStart(2, '0')}`,
      name: '',
      defaultCreditLimit: 500000,
      defaultDiscountRate: 0,
      notes: '',
      isActive: true,
      orgId: activeOrgId || ORG_ID,
      createdBy: userProfile?.uid || '',
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    try {
      const isNew = !customerGroups.some((g) => g.id === editing.id);
      const scopedGroup: CustomerGroup = { ...editing, orgId: activeOrgId };
      const { savedOffline } = await saveWithOfflineFallback({
        onlineAction: () => saveMasterRecord('customer_groups', scopedGroup, isNew),
        offlineDraft: {
          idempotencyKey: `mst_customer_groups_${scopedGroup.id}`,
          orgId: activeOrgId,
          entityType: 'master',
          collectionName: 'customer_groups',
          title: `مجموعة عملاء: ${scopedGroup.name}`,
          payload: scopedGroup,
          isNew,
          createdAt: new Date().toISOString(),
          syncStatus: 'pending',
        },
      });
      notify(
        savedOffline ? 'info' : 'success',
        savedOffline
          ? `تم حفظ مجموعة العملاء "${scopedGroup.name}" محلياً للمزامنة عند الاتصال.`
          : `تم حفظ مجموعة العملاء "${scopedGroup.name}"`
      );
      setEditing(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ مجموعة العملاء');
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-bold text-slate-900 dark:text-[#e6ede9]">مجموعات العملاء والتجار</h2>
          <p className="text-xs text-slate-500 dark:text-[#8fa59d] mt-0.5">تنظيم حدود الائتمان وشرائح التجار والمشترين الآجلين</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 dark:text-[#738a82] absolute right-3 top-2.5" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث..." className="pr-9 pl-3 py-1.5 text-xs border border-slate-300 dark:border-[#324942] rounded-lg bg-paper text-slate-900 dark:text-[#e6ede9]" />
          </div>
          {can('create') && (
            <button onClick={openNew} className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 text-white text-sm font-medium rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0">
              <Plus className="w-4 h-4" />
              مجموعة عملاء جديدة
            </button>
          )}
        </div>
      </div>

      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
            <tr>
              <th className="px-4 py-3 text-right">الكود</th>
              <th className="px-4 py-3 text-right">اسم المجموعة</th>
              <th className="px-4 py-3 text-left">سقف الائتمان الافتراضي</th>
              <th className="px-4 py-3 text-center">نسبة الخصم %</th>
              <th className="px-4 py-3 text-center">عدد العملاء</th>
              <th className="px-4 py-3 text-center">الفواتير المرتبطة</th>
              <th className="px-4 py-3 text-center">إجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-[#22342f] tabular-nums">
            {filteredGroups.map((g) => {
              const memberIds = new Set(customers.filter((c) => c.groupId === g.id).map((c) => c.id));
              const count = memberIds.size;
              const linkedInvoices = invoices.filter(
                (i) => !i.deletedAt && i.creditLines.some((cl) => memberIds.has(cl.customerId))
              ).length;
              return (
                <tr key={g.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]/70">
                  <td className="px-4 py-3 font-mono text-xs text-slate-500 dark:text-[#8fa59d]">{g.code}</td>
                  <td className="px-4 py-3 font-semibold text-slate-900 dark:text-[#e6ede9]">{g.name}</td>
                  <td className="px-4 py-3 text-left font-medium text-slate-800 dark:text-[#dce5e0]">{formatNum(g.defaultCreditLimit)}</td>
                  <td className="px-4 py-3 text-center text-slate-700 dark:text-[#c7d5cf]">{g.defaultDiscountRate}%</td>
                  <td className="px-4 py-3 text-center text-slate-700 dark:text-[#c7d5cf]">{count}</td>
                  <td className="px-4 py-3 text-center font-semibold text-teal-800 dark:text-emerald-300">{linkedInvoices}</td>
                  <td className="px-4 py-3 text-center">
                    <div className="inline-flex items-center gap-2">
                      {can('update') && <button onClick={() => setEditing(g)} className="text-slate-600 dark:text-[#a8bcb4] hover:text-teal-700 dark:hover:text-emerald-400 cursor-pointer"><Edit3 className="w-4 h-4" /></button>}
                      {can('delete') && count === 0 && (
                        <button onClick={() => setDelTarget({ col: 'customer_groups', id: g.id, label: g.name })} className="text-slate-500 dark:text-[#8fa59d] hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl shadow-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="font-bold text-slate-900 dark:text-[#e6ede9]">مجموعة عملاء</h3>
              <button type="button" onClick={() => setEditing(null)} className="text-slate-400 dark:text-[#8fa59d] hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">الكود</label>
                <input required value={editing.code} onChange={(e) => setEditing({ ...editing, code: e.target.value })} className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm bg-paper text-slate-900 dark:text-[#e6ede9]" />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">اسم المجموعة</label>
                <input required value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm bg-paper text-slate-900 dark:text-[#e6ede9]" />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">سقف الائتمان</label>
                <input type="number" min={0} value={editing.defaultCreditLimit} onChange={(e) => setEditing({ ...editing, defaultCreditLimit: Number(e.target.value) })} className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm tabular-nums bg-paper text-slate-900 dark:text-[#e6ede9]" />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">الخصم الافتراضي %</label>
                <input type="number" min={0} step="0.5" value={editing.defaultDiscountRate} onChange={(e) => setEditing({ ...editing, defaultDiscountRate: Number(e.target.value) })} className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm tabular-nums bg-paper text-slate-900 dark:text-[#e6ede9]" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 text-sm border border-slate-300 dark:border-[#324942] rounded-lg text-slate-700 dark:text-[#c7d5cf] hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer">إلغاء</button>
              <button type="submit" className="px-5 py-2 text-sm bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer">حفظ</button>
            </div>
          </form>
        </div>
      )}

      <DeletePrompt target={delTarget} onClose={() => setDelTarget(null)} />
    </div>
  );
};

// ============================================================
// 6. ACCOUNT GROUPS SCREEN
// ============================================================

export const AccountGroupsScreen: React.FC = () => {
  const { accountGroups, chartAccounts, userProfile, activeOrgId, saveWithOfflineFallback, can, notify } = useErp();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<AccountGroup | null>(null);
  const [delTarget, setDelTarget] = useState<{ col: string; id: string; label: string } | null>(null);

  const filteredGroups = accountGroups.filter(
    (g) => !search.trim() || g.name.includes(search.trim()) || g.code.includes(search.trim()) || g.category.includes(search.trim())
  );

  const openNew = () => {
    setEditing({
      id: generateId('ag'),
      code: String(accountGroups.length + 1),
      name: '',
      category: 'أصول',
      nature: 'مدين',
      notes: '',
      isActive: true,
      orgId: activeOrgId || ORG_ID,
      createdBy: userProfile?.uid || '',
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    try {
      const isNew = !accountGroups.some((g) => g.id === editing.id);
      const scopedGroup: AccountGroup = { ...editing, orgId: activeOrgId };
      const { savedOffline } = await saveWithOfflineFallback({
        onlineAction: () => saveMasterRecord('account_groups', scopedGroup, isNew),
        offlineDraft: {
          idempotencyKey: `mst_account_groups_${scopedGroup.id}`,
          orgId: activeOrgId,
          entityType: 'master',
          collectionName: 'account_groups',
          title: `مجموعة حسابات: ${scopedGroup.name}`,
          payload: scopedGroup,
          isNew,
          createdAt: new Date().toISOString(),
          syncStatus: 'pending',
        },
      });
      notify(
        savedOffline ? 'info' : 'success',
        savedOffline
          ? `تم حفظ مجموعة الحسابات "${scopedGroup.name}" محلياً للمزامنة عند الاتصال.`
          : `تم حفظ مجموعة الحسابات "${scopedGroup.name}"`
      );
      setEditing(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ مجموعة الحسابات');
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-bold text-slate-900 dark:text-[#e6ede9]">مجموعات وتصنيفات الحسابات الرئيسية</h2>
          <p className="text-xs text-slate-500 dark:text-[#8fa59d] mt-0.5">التبويب المحاسبي الرئيسي للقوائم المالية (أصول، التزامات، حقوق ملكية، إيرادات، مصروفات)</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 dark:text-[#738a82] absolute right-3 top-2.5" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث..." className="pr-9 pl-3 py-1.5 text-xs border border-slate-300 dark:border-[#324942] rounded-lg bg-paper text-slate-900 dark:text-[#e6ede9]" />
          </div>
          {can('create') && (
            <button onClick={openNew} className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 text-white text-sm font-medium rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap shrink-0">
              <Plus className="w-4 h-4" />
              مجموعة حسابات
            </button>
          )}
        </div>
      </div>

      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
            <tr>
              <th className="px-4 py-3 text-right">الرمز</th>
              <th className="px-4 py-3 text-right">اسم المجموعة</th>
              <th className="px-4 py-3 text-right">التصنيف</th>
              <th className="px-4 py-3 text-center">الطبيعة</th>
              <th className="px-4 py-3 text-center">الحسابات المرتبطة</th>
              <th className="px-4 py-3 text-center">إجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-[#22342f] tabular-nums">
            {filteredGroups.map((g) => {
              const count = chartAccounts.filter((a) => a.groupId === g.id).length;
              return (
                <tr key={g.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]/70">
                  <td className="px-4 py-3 font-mono font-bold text-slate-700 dark:text-[#c7d5cf]">{g.code}</td>
                  <td className="px-4 py-3 font-semibold text-slate-900 dark:text-[#e6ede9]">{g.name}</td>
                  <td className="px-4 py-3 text-slate-700 dark:text-[#c7d5cf]">{g.category}</td>
                  <td className="px-4 py-3 text-center font-medium text-slate-800 dark:text-[#dce5e0]">{g.nature}</td>
                  <td className="px-4 py-3 text-center text-slate-700 dark:text-[#c7d5cf]">{count}</td>
                  <td className="px-4 py-3 text-center">
                    <div className="inline-flex items-center gap-2">
                      {can('update') && <button onClick={() => setEditing(g)} className="text-slate-600 dark:text-[#a8bcb4] hover:text-teal-700 dark:hover:text-emerald-400 cursor-pointer"><Edit3 className="w-4 h-4" /></button>}
                      {can('delete') && count === 0 && (
                        <button onClick={() => setDelTarget({ col: 'account_groups', id: g.id, label: g.name })} className="text-slate-500 dark:text-[#8fa59d] hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl shadow-xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="font-bold text-slate-900 dark:text-[#e6ede9]">مجموعة حسابات</h3>
              <button type="button" onClick={() => setEditing(null)} className="text-slate-400 dark:text-[#8fa59d] hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">الرمز</label>
                <input required value={editing.code} onChange={(e) => setEditing({ ...editing, code: e.target.value })} className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm font-mono bg-paper text-slate-900 dark:text-[#e6ede9]" />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">الاسم</label>
                <input required value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className="w-full border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm bg-paper text-slate-900 dark:text-[#e6ede9]" />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">التصنيف</label>
                <SearchableSelect
                  value={editing.category}
                  onChange={(val) => setEditing({ ...editing, category: val as AccountCategory })}
                  ariaLabel="التصنيف"
                  options={ACCOUNT_CATEGORIES.map((c) => ({ value: c, label: c }))}
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">الطبيعة</label>
                <SearchableSelect
                  value={editing.nature}
                  onChange={(val) => setEditing({ ...editing, nature: val as AccountNature })}
                  ariaLabel="الطبيعة"
                  options={[
                    { value: 'مدين', label: 'مدين' },
                    { value: 'دائن', label: 'دائن' },
                  ]}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 text-sm border border-slate-300 dark:border-[#324942] rounded-lg text-slate-700 dark:text-[#c7d5cf] hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer">إلغاء</button>
              <button type="submit" className="px-5 py-2 text-sm bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer">حفظ</button>
            </div>
          </form>
        </div>
      )}

      <DeletePrompt target={delTarget} onClose={() => setDelTarget(null)} />
    </div>
  );
};
