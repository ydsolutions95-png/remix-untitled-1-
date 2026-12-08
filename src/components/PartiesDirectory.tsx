import React, { useMemo, useRef, useState } from 'react';
import { BookOpen, Download, Edit3, FileSpreadsheet, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { ORG_ID } from '../data/seedData';
import { saveMasterRecord, softDeleteRecord } from '../services/erpService';
import { BrokerEmployee, BrokerRole, CreditCustomer, CustomerKind, FarmerSupplier, SupplierKind } from '../types/accounting';
import {
  calculateBrokerSummary,
  calculateInvoiceTotals,
  formatNum,
  generateId,
  isValidInternationalPhone,
  normalizeInternationalPhone,
  roundMoney,
} from '../utils/format';
import {
  downloadExcelTemplate,
  exportToExcel,
  parseExcelBoolean,
  parseExcelFile,
  pickExcelField,
} from '../utils/excel';
import { useShortcutAction } from '../utils/shortcuts';
import { SearchableSelect } from './SearchableSelect';

export const PartiesDirectory: React.FC = () => {
  const {
    farmers,
    customers,
    brokers,
    supplierGroups,
    customerGroups,
    invoices,
    vouchers,
    openLedgerForParty,
    systemSettings,
    userProfile,
    activeOrgId,
    isOnline,
    isOfflineSession,
    saveWithOfflineFallback,
    can,
    notify,
  } = useErp();

  const [tab, setTab] = useState<'farmers' | 'customers' | 'brokers'>('farmers');
  const [search, setSearch] = useState('');

  const [editingFarmer, setEditingFarmer] = useState<FarmerSupplier | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<CreditCustomer | null>(null);
  const [editingBroker, setEditingBroker] = useState<BrokerEmployee | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ col: string; id: string; label: string } | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [importing, setImporting] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useShortcutAction((action) => {
    const order: ('farmers' | 'customers' | 'brokers')[] = ['farmers', 'customers', 'brokers'];
    if (action === 'tab:next') {
      setTab(order[(order.indexOf(tab) + 1) % order.length]);
    } else if (action === 'tab:prev') {
      setTab(order[(order.indexOf(tab) + order.length - 1) % order.length]);
    }
  });

  const farmerBalances = useMemo(() => {
    const map = new Map<string, number>();
    for (const f of farmers) {
      let bal = Number(f.openingBalance) || 0;
      for (const inv of invoices.filter((i) => !i.deletedAt && i.farmerId === f.id && i.isPosted && i.status === 'posted')) {
        const t = calculateInvoiceTotals(inv);
        const rate = Number(inv.exchangeRate) || 1;
        bal += t.remainingBalance * rate;
      }
      for (const v of vouchers.filter((x) => !x.deletedAt && x.partyType === 'supplier' && x.partyId === f.id && x.isPosted && x.status === 'posted')) {
        const val = (Number(v.amount) || 0) * (Number(v.exchangeRate) || 1);
        bal += v.type === 'payment' ? -val : val;
      }
      map.set(f.id, roundMoney(bal));
    }
    return map;
  }, [farmers, invoices, vouchers]);

  const customerBalances = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of customers) {
      let bal = Number(c.openingBalance) || 0;
      for (const inv of invoices.filter((i) => !i.deletedAt && i.isPosted && i.status === 'posted')) {
        const rate = Number(inv.exchangeRate) || 1;
        for (const cl of inv.creditLines) {
          if (cl.customerId === c.id) {
            const lineRate = Number(cl.exchangeRate) || rate;
            bal += (Number(cl.qty) * Number(cl.price) + (Number(cl.fees) || 0)) * lineRate;
          }
        }
      }
      for (const v of vouchers.filter((x) => !x.deletedAt && x.partyType === 'customer' && x.partyId === c.id && x.isPosted && x.status === 'posted')) {
        const val = (Number(v.amount) || 0) * (Number(v.exchangeRate) || 1);
        bal += v.type === 'receipt' ? -val : val;
      }
      map.set(c.id, roundMoney(bal));
    }
    return map;
  }, [customers, invoices, vouchers]);

  const filteredFarmers = farmers.filter(
    (f) => !search.trim() || f.name.includes(search.trim()) || f.code.includes(search.trim()) || f.region.includes(search.trim())
  );
  const filteredCustomers = customers.filter(
    (c) => !search.trim() || c.name.includes(search.trim()) || c.code.includes(search.trim())
  );
  const filteredBrokers = brokers.filter(
    (b) => !search.trim() || b.name.includes(search.trim()) || b.code.includes(search.trim())
  );

  const validateContactChannels = (phone: string, enableSms?: boolean, enableWhatsapp?: boolean): string | null => {
    const normalized = normalizeInternationalPhone(phone);
    if (enableSms || enableWhatsapp) {
      if (!normalized) {
        return 'رقم الهاتف إجباري عند تفعيل رسائل SMS أو واتس آب.';
      }
      if (!isValidInternationalPhone(normalized)) {
        return 'يجب إدخال رقم الهاتف بالصيغة الدولية الصحيحة (مثال: +967770000000).';
      }
    }
    return null;
  };

  const handleSaveFarmer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFarmer) return;
    const contactErr = validateContactChannels(editingFarmer.phone, editingFarmer.enableSms, editingFarmer.enableWhatsapp);
    if (contactErr) {
      notify('error', contactErr);
      return;
    }
    if (
      editingFarmer.commissionRate !== null &&
      editingFarmer.commissionRate !== undefined &&
      (Number.isNaN(editingFarmer.commissionRate) || editingFarmer.commissionRate < 0 || editingFarmer.commissionRate > 100)
    ) {
      notify('error', 'نسبة العمولة يجب أن تكون بين 0 و 100.');
      return;
    }
    try {
      const isNew = !farmers.some((f) => f.id === editingFarmer.id);
      const scoped: FarmerSupplier = {
        ...editingFarmer,
        phone: normalizeInternationalPhone(editingFarmer.phone),
        orgId: activeOrgId,
      };
      const { savedOffline } = await saveWithOfflineFallback({
        onlineAction: () => saveMasterRecord('farmers', scoped, isNew),
        offlineDraft: {
          idempotencyKey: `mst_farmers_${scoped.id}`,
          orgId: activeOrgId,
          entityType: 'master',
          collectionName: 'farmers',
          title: `مزارع: ${scoped.name}`,
          payload: scoped,
          isNew,
          createdAt: new Date().toISOString(),
          syncStatus: 'pending',
        },
      });
      notify(
        savedOffline ? 'info' : 'success',
        savedOffline
          ? `تم حفظ بيانات المزارع ${scoped.name} محلياً للمزامنة عند الاتصال.`
          : `تم حفظ بيانات المزارع ${scoped.name}`
      );
      setEditingFarmer(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ بيانات المزارع');
    }
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCustomer) return;
    const contactErr = validateContactChannels(editingCustomer.phone, editingCustomer.enableSms, editingCustomer.enableWhatsapp);
    if (contactErr) {
      notify('error', contactErr);
      return;
    }
    try {
      const isNew = !customers.some((c) => c.id === editingCustomer.id);
      const scoped: CreditCustomer = {
        ...editingCustomer,
        phone: normalizeInternationalPhone(editingCustomer.phone),
        orgId: activeOrgId,
      };
      const { savedOffline } = await saveWithOfflineFallback({
        onlineAction: () => saveMasterRecord('customers', scoped, isNew),
        offlineDraft: {
          idempotencyKey: `mst_customers_${scoped.id}`,
          orgId: activeOrgId,
          entityType: 'master',
          collectionName: 'customers',
          title: `عميل: ${scoped.name}`,
          payload: scoped,
          isNew,
          createdAt: new Date().toISOString(),
          syncStatus: 'pending',
        },
      });
      notify(
        savedOffline ? 'info' : 'success',
        savedOffline
          ? `تم حفظ بيانات العميل ${scoped.name} محلياً للمزامنة عند الاتصال.`
          : `تم حفظ بيانات العميل ${scoped.name}`
      );
      setEditingCustomer(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ بيانات العميل');
    }
  };

  const handleSaveBroker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBroker) return;
    const contactErr = validateContactChannels(editingBroker.phone, editingBroker.enableSms, editingBroker.enableWhatsapp);
    if (contactErr) {
      notify('error', contactErr);
      return;
    }
    try {
      const isNew = !brokers.some((b) => b.id === editingBroker.id);
      const scoped: BrokerEmployee = {
        ...editingBroker,
        phone: normalizeInternationalPhone(editingBroker.phone),
        orgId: activeOrgId,
      };
      const { savedOffline } = await saveWithOfflineFallback({
        onlineAction: () => saveMasterRecord('brokers', scoped, isNew),
        offlineDraft: {
          idempotencyKey: `mst_brokers_${scoped.id}`,
          orgId: activeOrgId,
          entityType: 'master',
          collectionName: 'brokers',
          title: `دلال/موظف: ${scoped.name}`,
          payload: scoped,
          isNew,
          createdAt: new Date().toISOString(),
          syncStatus: 'pending',
        },
      });
      notify(
        savedOffline ? 'info' : 'success',
        savedOffline
          ? `تم حفظ بيانات ${scoped.name} محلياً للمزامنة عند الاتصال.`
          : `تم حفظ بيانات ${scoped.name}`
      );
      setEditingBroker(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ بيانات الدلال / الموظف');
    }
  };

  const handleExportTabExcel = () => {
    if (tab === 'farmers') {
      exportToExcel(
        'المزارعون_والموردون.xlsx',
        'الموردون',
        ['رقم الحساب', 'المرجع الخارجي', 'الاسم', 'المجموعة', 'الهاتف', 'المنطقة', 'نسبة العمولة %', 'الرصيد الافتتاحي', 'تفعيل SMS', 'تفعيل واتس آب', 'مورد عميل', 'خاضع للرسوم', 'مبلغ الرسوم'],
        filteredFarmers.map((f) => [
          f.code,
          f.externalRef,
          f.name,
          supplierGroups.find((g) => g.id === f.groupId)?.name || '',
          f.phone,
          f.region,
          f.commissionRate ?? '',
          f.openingBalance,
          f.enableSms ? 'نعم' : 'لا',
          f.enableWhatsapp ? 'نعم' : 'لا',
          f.isAlsoCustomer ? 'نعم' : 'لا',
          f.isSubjectToFees ? 'نعم' : 'لا',
          f.feeAmount ?? '',
        ])
      );
      notify('success', 'تم تصدير بيانات المزارعين والموردين إلى Excel');
    } else if (tab === 'customers') {
      exportToExcel(
        'العملاء_والتجار.xlsx',
        'العملاء',
        ['رقم العميل', 'الاسم', 'المجموعة', 'الهاتف', 'الحد الائتماني', 'الرصيد الافتتاحي', 'تفعيل SMS', 'تفعيل واتس آب', 'خاضع للرسوم', 'مبلغ الرسوم'],
        filteredCustomers.map((c) => [
          c.code,
          c.name,
          customerGroups.find((g) => g.id === c.groupId)?.name || '',
          c.phone,
          c.creditLimit || 0,
          c.openingBalance,
          c.enableSms ? 'نعم' : 'لا',
          c.enableWhatsapp ? 'نعم' : 'لا',
          c.isSubjectToFees ? 'نعم' : 'لا',
          c.feeAmount ?? '',
        ])
      );
      notify('success', 'تم تصدير بيانات العملاء والتجار إلى Excel');
    } else {
      exportToExcel(
        'الدلالون_والموظفون.xlsx',
        'الموظفون',
        ['الرقم الوظيفي', 'الاسم', 'الصفة / الدور', 'الهاتف', 'نسبة الدلالة %', 'الرصيد الافتتاحي', 'تفعيل SMS', 'تفعيل واتس آب'],
        filteredBrokers.map((b) => [
          b.code,
          b.name,
          b.role,
          b.phone,
          b.commissionShare,
          b.openingBalance,
          b.enableSms ? 'نعم' : 'لا',
          b.enableWhatsapp ? 'نعم' : 'لا',
        ])
      );
      notify('success', 'تم تصدير بيانات الدلالين والموظفين إلى Excel');
    }
  };

  const handleDownloadTabTemplate = () => {
    if (tab === 'farmers') {
      downloadExcelTemplate('نموذج_استيراد_الموردين.xlsx', 'الموردون', [
        { header: 'رقم الحساب', sample: '2101-101' },
        { header: 'المرجع الخارجي', sample: 'EXT-101' },
        { header: 'الاسم', sample: 'أحمد صالح المزارع' },
        { header: 'المجموعة', sample: supplierGroups[0]?.name || '' },
        { header: 'الهاتف', sample: '+967770000001' },
        { header: 'المنطقة', sample: 'قاع جهران - ذمار' },
        { header: 'نسبة العمولة %', sample: 5 },
        { header: 'الرصيد الافتتاحي', sample: 0 },
        { header: 'تفعيل SMS', sample: 'لا' },
        { header: 'تفعيل واتس آب', sample: 'لا' },
        { header: 'مورد عميل', sample: 'لا' },
        { header: 'خاضع للرسوم', sample: 'لا' },
        { header: 'مبلغ الرسوم', sample: '' },
      ]);
    } else if (tab === 'customers') {
      downloadExcelTemplate('نموذج_استيراد_العملاء.xlsx', 'العملاء', [
        { header: 'رقم العميل', sample: '1102-101' },
        { header: 'الاسم', sample: 'تاجر الخضار النموذجي' },
        { header: 'المجموعة', sample: customerGroups[0]?.name || '' },
        { header: 'الهاتف', sample: '+967770000002' },
        { header: 'الحد الائتماني', sample: 1000000 },
        { header: 'الرصيد الافتتاحي', sample: 0 },
        { header: 'تفعيل SMS', sample: 'لا' },
        { header: 'تفعيل واتس آب', sample: 'لا' },
        { header: 'خاضع للرسوم', sample: 'لا' },
        { header: 'مبلغ الرسوم', sample: '' },
      ]);
    } else {
      downloadExcelTemplate('نموذج_استيراد_الدلالين.xlsx', 'الموظفون', [
        { header: 'الرقم الوظيفي', sample: 'BRK-101' },
        { header: 'الاسم', sample: 'سعيد الدلال' },
        { header: 'الصفة / الدور', sample: 'دلال / مندوب' },
        { header: 'الهاتف', sample: '+967770000003' },
        { header: 'نسبة الدلالة %', sample: 20 },
        { header: 'الرصيد الافتتاحي', sample: 0 },
        { header: 'تفعيل SMS', sample: 'لا' },
        { header: 'تفعيل واتس آب', sample: 'لا' },
      ]);
    }
  };

  const handleImportExcelFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImporting(true);
    try {
      const { rows } = await parseExcelFile(file);
      let successCount = 0;
      let skippedCount = 0;
      const errors: string[] = [];

      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const rowNum = i + 2;
        const name = pickExcelField(row, ['الاسم', 'اسم المورد / المزارع', 'اسم العميل', 'name']);
        if (!name) {
          skippedCount++;
          errors.push(`صف ${rowNum}: الاسم مفقود`);
          continue;
        }
        const rawPhone = pickExcelField(row, ['الهاتف', 'رقم الهاتف', 'phone']);
        const normalizedPhone = normalizeInternationalPhone(rawPhone);
        const enableSms = parseExcelBoolean(pickExcelField(row, ['تفعيل SMS', 'تفعيل رسائل SMS', 'enableSms']));
        const enableWhatsapp = parseExcelBoolean(pickExcelField(row, ['تفعيل واتس آب', 'تفعيل واتساب', 'enableWhatsapp']));
        if ((enableSms || enableWhatsapp) && !isValidInternationalPhone(normalizedPhone)) {
          skippedCount++;
          errors.push(`صف ${rowNum} (${name}): الهاتف غير صالح بالصيغة الدولية`);
          continue;
        }

        if (tab === 'farmers') {
          const grpInput = pickExcelField(row, ['المجموعة', 'groupId', 'group']);
          const grp =
            supplierGroups.find((g) => g.name === grpInput || g.code === grpInput || g.id === grpInput) ||
            supplierGroups[0];
          const rawComm = pickExcelField(row, ['نسبة العمولة %', 'نسبة العمولة', 'commissionRate']);
          const commissionRate = rawComm !== '' ? Number(rawComm) : null;
          const isAlsoCustomer = parseExcelBoolean(pickExcelField(row, ['مورد عميل', 'isAlsoCustomer']));
          const isSubjectToFees = isAlsoCustomer && parseExcelBoolean(pickExcelField(row, ['خاضع للرسوم', 'isSubjectToFees']));
          const rawFee = pickExcelField(row, ['مبلغ الرسوم', 'feeAmount']);
          const rec: FarmerSupplier = {
            id: generateId('frm'),
            code: pickExcelField(row, ['رقم الحساب', 'الكود', 'code']) || `2101-${String(farmers.length + successCount + 1).padStart(3, '0')}`,
            externalRef: pickExcelField(row, ['المرجع الخارجي', 'externalRef']),
            name,
            phone: normalizedPhone,
            region: pickExcelField(row, ['المنطقة', 'region']) || 'ذمار',
            groupId: grp?.id || '',
            openingBalance: Number(pickExcelField(row, ['الرصيد الافتتاحي', 'openingBalance'])) || 0,
            commissionRate: commissionRate !== null && Number.isFinite(commissionRate) && commissionRate >= 0 && commissionRate <= 100 ? commissionRate : null,
            enableSms,
            enableWhatsapp,
            isAlsoCustomer,
            isSubjectToFees,
            feeAmount: isAlsoCustomer && rawFee !== '' && Number.isFinite(Number(rawFee)) ? Number(rawFee) : null,
            orgId: activeOrgId || ORG_ID,
            createdBy: userProfile?.uid || '',
          };
          await saveWithOfflineFallback({
            onlineAction: () => saveMasterRecord('farmers', rec, true),
            offlineDraft: {
              idempotencyKey: `mst_farmers_${rec.id}`,
              orgId: activeOrgId || ORG_ID,
              entityType: 'master',
              collectionName: 'farmers',
              title: `مزارع: ${rec.name}`,
              payload: rec,
              isNew: true,
              createdAt: new Date().toISOString(),
              syncStatus: 'pending',
            },
          });
          successCount++;
        } else if (tab === 'customers') {
          const grpInput = pickExcelField(row, ['المجموعة', 'مجموعة العملاء', 'groupId', 'group']);
          const grp =
            customerGroups.find((g) => g.name === grpInput || g.code === grpInput || g.id === grpInput) ||
            customerGroups[0];
          const isSubjectToFees = parseExcelBoolean(pickExcelField(row, ['خاضع للرسوم', 'isSubjectToFees']));
          const rawFee = pickExcelField(row, ['مبلغ الرسوم', 'feeAmount']);
          const rec: CreditCustomer = {
            id: generateId('cus'),
            code: pickExcelField(row, ['رقم العميل', 'الكود', 'code']) || `1102-${String(customers.length + successCount + 1).padStart(3, '0')}`,
            name,
            phone: normalizedPhone,
            groupId: grp?.id || '',
            creditLimit: Number(pickExcelField(row, ['الحد الائتماني', 'creditLimit'])) || grp?.defaultCreditLimit || 1000000,
            openingBalance: Number(pickExcelField(row, ['الرصيد الافتتاحي', 'openingBalance'])) || 0,
            enableSms,
            enableWhatsapp,
            isSubjectToFees,
            feeAmount: rawFee !== '' && Number.isFinite(Number(rawFee)) ? Number(rawFee) : null,
            orgId: activeOrgId || ORG_ID,
            createdBy: userProfile?.uid || '',
          };
          await saveWithOfflineFallback({
            onlineAction: () => saveMasterRecord('customers', rec, true),
            offlineDraft: {
              idempotencyKey: `mst_customers_${rec.id}`,
              orgId: activeOrgId || ORG_ID,
              entityType: 'master',
              collectionName: 'customers',
              title: `عميل: ${rec.name}`,
              payload: rec,
              isNew: true,
              createdAt: new Date().toISOString(),
              syncStatus: 'pending',
            },
          });
          successCount++;
        } else {
          const rawRole = pickExcelField(row, ['الصفة / الدور', 'الدور', 'role']);
          const validRoles: BrokerRole[] = ['دلال / مندوب', 'محاسب', 'أمين صندوق', 'مشرف بوابة', 'متحصل'];
          const role = (validRoles.includes(rawRole as BrokerRole) ? rawRole : 'دلال / مندوب') as BrokerRole;
          const rec: BrokerEmployee = {
            id: generateId('brk'),
            code: pickExcelField(row, ['الرقم الوظيفي', 'الكود', 'code']) || `BRK-${String(brokers.length + successCount + 1).padStart(2, '0')}`,
            name,
            role,
            phone: normalizedPhone,
            commissionShare: Number(pickExcelField(row, ['نسبة الدلالة %', 'نسبة الدلالة', 'commissionShare'])) || 0,
            openingBalance: Number(pickExcelField(row, ['الرصيد الافتتاحي', 'openingBalance'])) || 0,
            enableSms,
            enableWhatsapp,
            orgId: activeOrgId || ORG_ID,
            createdBy: userProfile?.uid || '',
          };
          await saveWithOfflineFallback({
            onlineAction: () => saveMasterRecord('brokers', rec, true),
            offlineDraft: {
              idempotencyKey: `mst_brokers_${rec.id}`,
              orgId: activeOrgId || ORG_ID,
              entityType: 'master',
              collectionName: 'brokers',
              title: `دلال/موظف: ${rec.name}`,
              payload: rec,
              isNew: true,
              createdAt: new Date().toISOString(),
              syncStatus: 'pending',
            },
          });
          successCount++;
        }
      }

      if (skippedCount > 0) {
        notify(
          successCount > 0 ? 'warning' : 'error',
          `تم استيراد ${successCount} سجل وتجاهل ${skippedCount} سجل (${errors.slice(0, 2).join('؛ ')})`
        );
      } else {
        notify('success', `تم استيراد ${successCount} سجل بنجاح من ملف Excel`);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر قراءة ملف Excel');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#192723] rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setTab('farmers')}
              className={`px-3 py-1.5 rounded-md cursor-pointer ${tab === 'farmers' ? 'bg-paper font-semibold shadow-sm text-slate-900 dark:text-[#e6ede9]' : 'text-slate-600 dark:text-[#a8bcb4]'}`}
            >
              المزارعون والموردون ({farmers.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('customers')}
              className={`px-3 py-1.5 rounded-md cursor-pointer ${tab === 'customers' ? 'bg-paper font-semibold shadow-sm text-slate-900 dark:text-[#e6ede9]' : 'text-slate-600 dark:text-[#a8bcb4]'}`}
            >
              العملاء والتجار ({customers.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('brokers')}
              className={`px-3 py-1.5 rounded-md cursor-pointer ${tab === 'brokers' ? 'bg-paper font-semibold shadow-sm text-slate-900 dark:text-[#e6ede9]' : 'text-slate-600 dark:text-[#a8bcb4]'}`}
            >
              الدلالون والموظفون ({brokers.length})
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 dark:text-[#738a82] absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث بالاسم أو رقم الحساب..."
              className="pr-9 pl-3 py-1.5 text-xs bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg w-56"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportTabExcel}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-teal-700 dark:text-emerald-400" />
            تصدير Excel
          </button>
          <button
            type="button"
            onClick={handleDownloadTabTemplate}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-slate-500" />
            نموذج Excel
          </button>
          {can('create') && (
            <>
              <input
                ref={importInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleImportExcelFile}
                className="hidden"
              />
              <button
                type="button"
                disabled={importing}
                onClick={() => importInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-teal-700/40 dark:border-emerald-700/60 bg-teal-50/70 dark:bg-emerald-950/30 text-teal-800 dark:text-emerald-300 rounded-lg hover:bg-teal-100/70 dark:hover:bg-emerald-900/40 cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                {importing ? 'جارٍ الاستيراد...' : 'استيراد Excel'}
              </button>
            </>
          )}

          {can('create') && (
            <button
              type="button"
              onClick={() => {
                if (tab === 'farmers') {
                  setEditingFarmer({
                    id: generateId('frm'),
                    code: `2101-00${farmers.length + 1}`,
                    externalRef: '',
                    name: '',
                    phone: '',
                    region: '',
                    groupId: supplierGroups[0]?.id || '',
                    openingBalance: 0,
                    commissionRate: null,
                    enableSms: false,
                    enableWhatsapp: false,
                    isAlsoCustomer: false,
                    isSubjectToFees: false,
                    feeAmount: null,
                    orgId: activeOrgId || ORG_ID,
                    createdBy: userProfile?.uid || '',
                  });
                } else if (tab === 'customers') {
                  setEditingCustomer({
                    id: generateId('cus'),
                    code: `1102-00${customers.length + 1}`,
                    name: '',
                    phone: '',
                    groupId: customerGroups[0]?.id || '',
                    creditLimit: customerGroups[0]?.defaultCreditLimit || 1000000,
                    openingBalance: 0,
                    enableSms: false,
                    enableWhatsapp: false,
                    isSubjectToFees: false,
                    feeAmount: null,
                    orgId: activeOrgId || ORG_ID,
                    createdBy: userProfile?.uid || '',
                  });
                } else {
                  setEditingBroker({
                    id: generateId('brk'),
                    code: `BRK-0${brokers.length + 1}`,
                    name: '',
                    role: 'دلال / مندوب',
                    phone: '',
                    commissionShare: 20,
                    openingBalance: 0,
                    enableSms: false,
                    enableWhatsapp: false,
                    orgId: activeOrgId || ORG_ID,
                    createdBy: userProfile?.uid || '',
                  });
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              {tab === 'farmers' ? 'إضافة مزارع' : tab === 'customers' ? 'إضافة عميل' : 'إضافة دلال / موظف'}
            </button>
          )}
        </div>
      </div>

      {/* Tables */}
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          {tab === 'farmers' && (
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <th className="px-3 py-3">رقم الحساب</th>
                  <th className="px-3 py-3">المرجع الخارجي</th>
                  <th className="px-3 py-3">اسم المورد / المزارع</th>
                  <th className="px-3 py-3">المجموعة</th>
                  <th className="px-3 py-3">الهاتف</th>
                  <th className="px-3 py-3">المنطقة</th>
                  <th className="px-3 py-3 text-left">الرصيد الافتتاحي</th>
                  <th className="px-3 py-3 text-left">صافي الرصيد الحالي</th>
                  <th className="px-3 py-3 text-left">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {filteredFarmers.map((f) => {
                  const grp = supplierGroups.find((g) => g.id === f.groupId);
                  const bal = farmerBalances.get(f.id) ?? f.openingBalance;
                  return (
                    <tr key={f.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]/70">
                      <td className="px-3 py-2.5 font-mono">{f.code}</td>
                      <td className="px-3 py-2.5 font-mono text-slate-500 dark:text-[#8fa59d]">{f.externalRef || '-'}</td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-[#e6ede9]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{f.name}</span>
                          {f.supplierKind && f.supplierKind !== 'farmer_consignment' && (
                            <span className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-slate-100 dark:bg-[#192723] text-slate-700 dark:text-[#c7d5cf] border border-slate-200 dark:border-[#324942]">
                              {f.supplierKind === 'commercial' ? 'مورد تجاري' : 'مزارع وتجاري'}
                            </span>
                          )}
                          {f.isAlsoCustomer && (
                            <span className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-teal-50 dark:bg-emerald-950/50 text-teal-700 dark:text-emerald-300 border border-teal-200 dark:border-emerald-800/60">
                              مورد عميل
                            </span>
                          )}
                          {typeof f.commissionRate === 'number' && (
                            <span className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60">
                              عمولة {f.commissionRate}%
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">{grp?.name || '-'}</td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">{f.phone || '-'}</td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">{f.region || '-'}</td>
                      <td className="px-3 py-2.5 text-left">{formatNum(f.openingBalance)}</td>
                      <td className="px-3 py-2.5 text-left font-bold text-teal-800 dark:text-emerald-300">{formatNum(bal)}</td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openLedgerForParty('supplier', f.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-teal-50 dark:bg-emerald-950/50 text-teal-800 dark:text-emerald-300 border border-teal-200 dark:border-emerald-800/60 rounded hover:bg-teal-100 dark:hover:bg-emerald-900/50 cursor-pointer"
                          >
                            <BookOpen className="w-3 h-3" />
                            كشف حساب
                          </button>
                          {can('update') && (
                            <button type="button" onClick={() => setEditingFarmer(f)} className="p-1 text-slate-600 dark:text-[#a8bcb4] hover:text-slate-900 dark:hover:text-[#e6ede9] cursor-pointer">
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {can('delete') && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ col: 'farmers', id: f.id, label: f.name })}
                              className="p-1 text-rose-600 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-300 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {tab === 'customers' && (
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <th className="px-3 py-3">رقم العميل</th>
                  <th className="px-3 py-3">اسم العميل / التاجر</th>
                  <th className="px-3 py-3">مجموعة العملاء</th>
                  <th className="px-3 py-3">الهاتف</th>
                  <th className="px-3 py-3 text-left">الحد الائتماني</th>
                  <th className="px-3 py-3 text-center">الرسوم</th>
                  <th className="px-3 py-3 text-left">الرصيد الافتتاحي</th>
                  <th className="px-3 py-3 text-left">المديونية الحالية</th>
                  <th className="px-3 py-3 text-left">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {filteredCustomers.map((c) => {
                  const grp = customerGroups.find((g) => g.id === c.groupId);
                  const bal = customerBalances.get(c.id) ?? c.openingBalance;
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]/70">
                      <td className="px-3 py-2.5 font-mono">{c.code}</td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-[#e6ede9]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{c.name}</span>
                          {c.customerKind && c.customerKind !== 'agency' && (
                            <span className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-slate-100 dark:bg-[#192723] text-slate-700 dark:text-[#c7d5cf] border border-slate-200 dark:border-[#324942]">
                              {c.customerKind === 'commercial' ? 'عميل تجاري' : 'وكالة وتجاري'}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">{grp?.name || '-'}</td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">{c.phone || '-'}</td>
                      <td className="px-3 py-2.5 text-left">{formatNum(c.creditLimit || grp?.defaultCreditLimit || 0)}</td>
                      <td className="px-3 py-2.5 text-center">
                        {c.isSubjectToFees ? (
                          <span className="inline-block px-2 py-0.5 text-[10px] font-medium rounded bg-teal-50 dark:bg-emerald-950/50 text-teal-700 dark:text-emerald-300 border border-teal-200 dark:border-emerald-800/60">
                            {typeof c.feeAmount === 'number' ? formatNum(c.feeAmount) : `افتراضي (${formatNum(systemSettings.defaultInvoiceFee)})`}
                          </span>
                        ) : (
                          <span className="text-slate-400 dark:text-[#738a82]">معفى</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-left">{formatNum(c.openingBalance)}</td>
                      <td className="px-3 py-2.5 text-left font-bold text-amber-800 dark:text-amber-300">{formatNum(bal)}</td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openLedgerForParty('customer', c.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-teal-50 dark:bg-emerald-950/50 text-teal-800 dark:text-emerald-300 border border-teal-200 dark:border-emerald-800/60 rounded hover:bg-teal-100 dark:hover:bg-emerald-900/50 cursor-pointer"
                          >
                            <BookOpen className="w-3 h-3" />
                            كشف حساب
                          </button>
                          {can('update') && (
                            <button type="button" onClick={() => setEditingCustomer(c)} className="p-1 text-slate-600 dark:text-[#a8bcb4] hover:text-slate-900 dark:hover:text-[#e6ede9] cursor-pointer">
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {can('delete') && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ col: 'customers', id: c.id, label: c.name })}
                              className="p-1 text-rose-600 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-300 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {tab === 'brokers' && (
            <table className="w-full text-xs text-right tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <th className="px-3 py-3">الرقم الوظيفي</th>
                  <th className="px-3 py-3">الاسم</th>
                  <th className="px-3 py-3">الصفة / الدور</th>
                  <th className="px-3 py-3 text-left">نسبة الدلالة</th>
                  <th className="px-3 py-3 text-left">المبيعات النقدية عليه</th>
                  <th className="px-3 py-3 text-left">الخصومات والمسحوبات</th>
                  <th className="px-3 py-3 text-left">الرسوم المرحلة</th>
                  <th className="px-3 py-3 text-left">صافي الرصيد الحالي</th>
                  <th className="px-3 py-3 text-left">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {filteredBrokers.map((b) => {
                  const s = calculateBrokerSummary(b, invoices, vouchers);
                  return (
                    <tr key={b.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]/70">
                      <td className="px-3 py-2.5 font-mono">{b.code}</td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-[#e6ede9]">{b.name}</td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">{b.role}</td>
                      <td className="px-3 py-2.5 text-left">{b.commissionShare}%</td>
                      <td className="px-3 py-2.5 text-left">{formatNum(s.cashSalesDebit)}</td>
                      <td className="px-3 py-2.5 text-left">{formatNum(s.discountsCredit + s.withdrawals)}</td>
                      <td className="px-3 py-2.5 text-left">{formatNum(s.fees)}</td>
                      <td className={`px-3 py-2.5 text-left font-bold ${s.balance >= 0 ? 'text-rose-700 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                        {formatNum(s.balance)} {s.balance >= 0 ? '(عليه)' : '(له)'}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openLedgerForParty('broker', b.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-teal-50 dark:bg-emerald-950/50 text-teal-800 dark:text-emerald-300 border border-teal-200 dark:border-emerald-800/60 rounded hover:bg-teal-100 dark:hover:bg-emerald-900/50 cursor-pointer"
                          >
                            <BookOpen className="w-3 h-3" />
                            كشف حساب
                          </button>
                          {can('update') && (
                            <button type="button" onClick={() => setEditingBroker(b)} className="p-1 text-slate-600 dark:text-[#a8bcb4] hover:text-slate-900 dark:hover:text-[#e6ede9] cursor-pointer">
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {can('delete') && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget({ col: 'brokers', id: b.id, label: b.name })}
                              className="p-1 text-rose-600 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-300 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Edit Modals */}
      {editingFarmer && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form onSubmit={handleSaveFarmer} className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-lg w-full p-5 space-y-4 text-xs shadow-xl">
            <div className="flex justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">بيانات المزارع / المورد</h3>
              <button type="button" onClick={() => setEditingFarmer(null)} className="text-slate-400 dark:text-[#738a82] hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الاسم</label>
                <input type="text" required value={editingFarmer.name} onChange={(e) => setEditingFarmer({ ...editingFarmer, name: e.target.value })} className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg" />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">رقم الحساب</label>
                <input type="text" required value={editingFarmer.code} onChange={(e) => setEditingFarmer({ ...editingFarmer, code: e.target.value })} className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg font-mono" />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المرجع الخارجي</label>
                <input type="text" value={editingFarmer.externalRef} onChange={(e) => setEditingFarmer({ ...editingFarmer, externalRef: e.target.value })} className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg font-mono" />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المجموعة</label>
                <SearchableSelect
                  value={editingFarmer.groupId}
                  onChange={(val) => setEditingFarmer({ ...editingFarmer, groupId: val })}
                  options={supplierGroups.map((g) => ({ value: g.id, label: g.name }))}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">
                  الهاتف {(editingFarmer.enableSms || editingFarmer.enableWhatsapp) ? <span className="text-rose-600">* (دولي)</span> : ''}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  required={Boolean(editingFarmer.enableSms || editingFarmer.enableWhatsapp)}
                  placeholder="+967770000000"
                  value={editingFarmer.phone}
                  onChange={(e) => setEditingFarmer({ ...editingFarmer, phone: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg font-mono text-left"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المنطقة</label>
                <input type="text" value={editingFarmer.region} onChange={(e) => setEditingFarmer({ ...editingFarmer, region: e.target.value })} className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg" />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">نسبة العمولة الخاصة % (اختياري)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  placeholder="حسب المجموعة"
                  value={editingFarmer.commissionRate ?? ''}
                  onChange={(e) =>
                    setEditingFarmer({
                      ...editingFarmer,
                      commissionRate: e.target.value === '' ? null : Number(e.target.value),
                    })
                  }
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الرصيد الافتتاحي (دائن له)</label>
                <input type="number" value={editingFarmer.openingBalance} onChange={(e) => setEditingFarmer({ ...editingFarmer, openingBalance: Number(e.target.value) })} className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg tabular-nums" />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">تصنيف المورد</label>
                <SearchableSelect
                  variant="compact"
                  value={editingFarmer.supplierKind || 'farmer_consignment'}
                  onChange={(val) => setEditingFarmer({ ...editingFarmer, supplierKind: val as SupplierKind })}
                  options={[
                    { value: 'farmer_consignment', label: 'مزارع أمانات' },
                    { value: 'commercial', label: 'مورد تجاري' },
                    { value: 'both', label: 'مزارع ومورد تجاري' },
                  ]}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الرقم الضريبي</label>
                <input type="text" value={editingFarmer.taxNo || ''} onChange={(e) => setEditingFarmer({ ...editingFarmer, taxNo: e.target.value })} className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg font-mono" />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">جهة الاتصال</label>
                <input type="text" value={editingFarmer.contactPerson || ''} onChange={(e) => setEditingFarmer({ ...editingFarmer, contactPerson: e.target.value })} className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg" />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">مدة السداد (أيام)</label>
                <input type="number" min={0} value={editingFarmer.paymentTermsDays || 0} onChange={(e) => setEditingFarmer({ ...editingFarmer, paymentTermsDays: Number(e.target.value) })} className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums" />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">العنوان التفصيلي</label>
                <input type="text" value={editingFarmer.address || ''} onChange={(e) => setEditingFarmer({ ...editingFarmer, address: e.target.value })} className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg" />
              </div>
              <div className="col-span-2 flex flex-wrap items-center gap-5 px-3 py-2 rounded-lg bg-slate-50/70 dark:bg-[#192723]/60 border border-slate-200 dark:border-[#263934]">
                <label className="inline-flex items-center gap-2 font-medium text-slate-800 dark:text-[#e6ede9] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingFarmer.enableSms)}
                    onChange={(e) => setEditingFarmer({ ...editingFarmer, enableSms: e.target.checked })}
                    className="rounded text-teal-700"
                  />
                  <span>تفعيل رسائل SMS</span>
                </label>
                <label className="inline-flex items-center gap-2 font-medium text-slate-800 dark:text-[#e6ede9] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingFarmer.enableWhatsapp)}
                    onChange={(e) => setEditingFarmer({ ...editingFarmer, enableWhatsapp: e.target.checked })}
                    className="rounded text-teal-700"
                  />
                  <span>تفعيل واتس آب</span>
                </label>
              </div>
              <div className="col-span-2 pt-2 border-t border-slate-100 dark:border-[#22342f] space-y-3">
                <label className="inline-flex items-center gap-2 font-medium text-slate-800 dark:text-[#e6ede9] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingFarmer.isAlsoCustomer)}
                    onChange={(e) =>
                      setEditingFarmer({
                        ...editingFarmer,
                        isAlsoCustomer: e.target.checked,
                        isSubjectToFees: e.target.checked ? Boolean(editingFarmer.isSubjectToFees) : false,
                        feeAmount: e.target.checked ? editingFarmer.feeAmount ?? null : null,
                      })
                    }
                    className="rounded text-teal-700"
                  />
                  <span>مورد عميل (يظهر ضمن قائمة العملاء في سطور شبكة فواتير البيع)</span>
                </label>
                {editingFarmer.isAlsoCustomer && (
                  <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-slate-50/70 dark:bg-[#192723]/60 border border-slate-200 dark:border-[#263934]">
                    <div className="flex items-center">
                      <label className="inline-flex items-center gap-2 text-slate-800 dark:text-[#e6ede9] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(editingFarmer.isSubjectToFees)}
                          onChange={(e) =>
                            setEditingFarmer({ ...editingFarmer, isSubjectToFees: e.target.checked })
                          }
                          className="rounded text-teal-700"
                        />
                        <span>خاضع للرسوم</span>
                      </label>
                    </div>
                    <div>
                      <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">مبلغ الرسوم</label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={editingFarmer.feeAmount ?? ''}
                        placeholder={`افتراضي (${formatNum(systemSettings.defaultInvoiceFee)})`}
                        onChange={(e) =>
                          setEditingFarmer({
                            ...editingFarmer,
                            feeAmount: e.target.value === '' ? null : Number(e.target.value),
                          })
                        }
                        className="w-full px-3 py-1.5 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg tabular-nums"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingFarmer(null)} className="px-3 py-1.5 border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer">إلغاء</button>
              <button type="submit" className="px-4 py-1.5 font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer">حفظ</button>
            </div>
          </form>
        </div>
      )}

      {editingCustomer && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form onSubmit={handleSaveCustomer} className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-lg w-full p-5 space-y-4 text-xs shadow-xl">
            <div className="flex justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">بيانات العميل / التاجر</h3>
              <button type="button" onClick={() => setEditingCustomer(null)} className="text-slate-400 dark:text-[#738a82] hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">اسم العميل</label>
                <input type="text" required value={editingCustomer.name} onChange={(e) => setEditingCustomer({ ...editingCustomer, name: e.target.value })} className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg" />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">رقم العميل</label>
                <input type="text" required value={editingCustomer.code} onChange={(e) => setEditingCustomer({ ...editingCustomer, code: e.target.value })} className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg font-mono" />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">المجموعة</label>
                <SearchableSelect
                  value={editingCustomer.groupId}
                  onChange={(val) => setEditingCustomer({ ...editingCustomer, groupId: val })}
                  options={customerGroups.map((g) => ({ value: g.id, label: g.name }))}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">
                  الهاتف {(editingCustomer.enableSms || editingCustomer.enableWhatsapp) ? <span className="text-rose-600">* (دولي)</span> : ''}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  required={Boolean(editingCustomer.enableSms || editingCustomer.enableWhatsapp)}
                  placeholder="+967770000000"
                  value={editingCustomer.phone}
                  onChange={(e) => setEditingCustomer({ ...editingCustomer, phone: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg font-mono text-left"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الحد الائتماني</label>
                <input type="number" value={editingCustomer.creditLimit || 0} onChange={(e) => setEditingCustomer({ ...editingCustomer, creditLimit: Number(e.target.value) })} className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg tabular-nums" />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الرصيد الافتتاحي (مدين عليه)</label>
                <input type="number" value={editingCustomer.openingBalance} onChange={(e) => setEditingCustomer({ ...editingCustomer, openingBalance: Number(e.target.value) })} className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg tabular-nums" />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">تصنيف العميل</label>
                <SearchableSelect
                  variant="compact"
                  value={editingCustomer.customerKind || 'agency'}
                  onChange={(val) => setEditingCustomer({ ...editingCustomer, customerKind: val as CustomerKind })}
                  options={[
                    { value: 'agency', label: 'تاجر سوق / أمانات' },
                    { value: 'commercial', label: 'عميل مبيعات تجارية' },
                    { value: 'both', label: 'وكالة وتجاري' },
                  ]}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الرقم الضريبي</label>
                <input type="text" value={editingCustomer.taxNo || ''} onChange={(e) => setEditingCustomer({ ...editingCustomer, taxNo: e.target.value })} className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg font-mono" />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">مدة السداد (أيام)</label>
                <input type="number" min={0} value={editingCustomer.paymentTermsDays || 0} onChange={(e) => setEditingCustomer({ ...editingCustomer, paymentTermsDays: Number(e.target.value) })} className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg tabular-nums" />
              </div>
              <div className="col-span-2">
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">العنوان</label>
                <input type="text" value={editingCustomer.address || ''} onChange={(e) => setEditingCustomer({ ...editingCustomer, address: e.target.value })} className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] rounded-lg" />
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 font-medium text-slate-800 dark:text-[#e6ede9] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingCustomer.isSubjectToFees)}
                    onChange={(e) => setEditingCustomer({ ...editingCustomer, isSubjectToFees: e.target.checked })}
                    className="rounded text-teal-700"
                  />
                  <span>خاضع للرسوم</span>
                </label>
              </div>
              <div className="col-span-2 flex flex-wrap items-center gap-5 px-3 py-2 rounded-lg bg-slate-50/70 dark:bg-[#192723]/60 border border-slate-200 dark:border-[#263934]">
                <label className="inline-flex items-center gap-2 font-medium text-slate-800 dark:text-[#e6ede9] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingCustomer.enableSms)}
                    onChange={(e) => setEditingCustomer({ ...editingCustomer, enableSms: e.target.checked })}
                    className="rounded text-teal-700"
                  />
                  <span>تفعيل رسائل SMS</span>
                </label>
                <label className="inline-flex items-center gap-2 font-medium text-slate-800 dark:text-[#e6ede9] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingCustomer.enableWhatsapp)}
                    onChange={(e) => setEditingCustomer({ ...editingCustomer, enableWhatsapp: e.target.checked })}
                    className="rounded text-teal-700"
                  />
                  <span>تفعيل واتس آب</span>
                </label>
              </div>
              <div className="col-span-2">
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">مبلغ الرسوم (اتركه فارغاً لاستخدام الافتراضي: {formatNum(systemSettings.defaultInvoiceFee)})</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={editingCustomer.feeAmount ?? ''}
                  placeholder={`الافتراضي (${formatNum(systemSettings.defaultInvoiceFee)})`}
                  onChange={(e) =>
                    setEditingCustomer({
                      ...editingCustomer,
                      feeAmount: e.target.value === '' ? null : Number(e.target.value),
                    })
                  }
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg tabular-nums"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingCustomer(null)} className="px-3 py-1.5 border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer">إلغاء</button>
              <button type="submit" className="px-4 py-1.5 font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer">حفظ</button>
            </div>
          </form>
        </div>
      )}

      {editingBroker && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form onSubmit={handleSaveBroker} className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-lg w-full p-5 space-y-4 text-xs shadow-xl">
            <div className="flex justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">بيانات الدلال / الموظف</h3>
              <button type="button" onClick={() => setEditingBroker(null)} className="text-slate-400 dark:text-[#738a82] hover:text-slate-700 dark:hover:text-[#e6ede9] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الاسم</label>
                <input type="text" required value={editingBroker.name} onChange={(e) => setEditingBroker({ ...editingBroker, name: e.target.value })} className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg" />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الرقم الوظيفي</label>
                <input type="text" required value={editingBroker.code} onChange={(e) => setEditingBroker({ ...editingBroker, code: e.target.value })} className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg font-mono" />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الصفة / الدور</label>
                <SearchableSelect
                  value={editingBroker.role}
                  onChange={(val) => setEditingBroker({ ...editingBroker, role: val as BrokerRole })}
                  options={[
                    { value: 'دلال / مندوب', label: 'دلال / مندوب' },
                    { value: 'متحصل', label: 'متحصل' },
                    { value: 'محاسب', label: 'محاسب' },
                    { value: 'أمين صندوق', label: 'أمين صندوق' },
                    { value: 'مشرف بوابة', label: 'مشرف بوابة' },
                  ]}
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">
                  الهاتف {(editingBroker.enableSms || editingBroker.enableWhatsapp) ? <span className="text-rose-600">* (دولي)</span> : ''}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  required={Boolean(editingBroker.enableSms || editingBroker.enableWhatsapp)}
                  placeholder="+967770000000"
                  value={editingBroker.phone}
                  onChange={(e) => setEditingBroker({ ...editingBroker, phone: e.target.value })}
                  className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg font-mono text-left"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">نسبة الدلالة %</label>
                <input type="number" value={editingBroker.commissionShare} onChange={(e) => setEditingBroker({ ...editingBroker, commissionShare: Number(e.target.value) })} className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg tabular-nums" />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-[#a8bcb4] mb-1">الرصيد الافتتاحي</label>
                <input type="number" value={editingBroker.openingBalance} onChange={(e) => setEditingBroker({ ...editingBroker, openingBalance: Number(e.target.value) })} className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg tabular-nums" />
              </div>
              <div className="col-span-2 flex flex-wrap items-center gap-5 px-3 py-2 rounded-lg bg-slate-50/70 dark:bg-[#192723]/60 border border-slate-200 dark:border-[#263934]">
                <label className="inline-flex items-center gap-2 font-medium text-slate-800 dark:text-[#e6ede9] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingBroker.enableSms)}
                    onChange={(e) => setEditingBroker({ ...editingBroker, enableSms: e.target.checked })}
                    className="rounded text-teal-700"
                  />
                  <span>تفعيل رسائل SMS</span>
                </label>
                <label className="inline-flex items-center gap-2 font-medium text-slate-800 dark:text-[#e6ede9] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editingBroker.enableWhatsapp)}
                    onChange={(e) => setEditingBroker({ ...editingBroker, enableWhatsapp: e.target.checked })}
                    className="rounded text-teal-700"
                  />
                  <span>تفعيل واتس آب</span>
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingBroker(null)} className="px-3 py-1.5 border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer">إلغاء</button>
              <button type="submit" className="px-4 py-1.5 font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer">حفظ</button>
            </div>
          </form>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-md w-full p-5 space-y-4 text-xs shadow-xl">
            <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">تأكيد الحذف المنطقي: {deleteTarget.label}</h3>
            <input
              type="text"
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
              placeholder="سبب الحذف (إلزامي)..."
              className="w-full px-3 py-2 bg-paper border border-slate-200 dark:border-[#263934] text-slate-900 dark:text-[#e6ede9] rounded-lg"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteTarget(null)} className="px-3 py-1.5 border border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf] rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer">إلغاء</button>
              <button
                type="button"
                disabled={!deleteReason.trim()}
                onClick={async () => {
                  if (!isOnline || isOfflineSession) {
                    notify('warning', 'الحذف المنطقي للسجلات يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
                    return;
                  }
                  try {
                    await softDeleteRecord(deleteTarget.col, deleteTarget.id, deleteReason.trim(), deleteTarget.label);
                    notify('success', 'تم النقل إلى سلة المحذوفات');
                    setDeleteTarget(null);
                    setDeleteReason('');
                  } catch (err) {
                    notify('error', err instanceof Error ? err.message : 'تعذر حذف السجل');
                  }
                }}
                className="px-4 py-1.5 bg-rose-700 text-white rounded-lg disabled:opacity-50 cursor-pointer"
              >
                حذف منطقي
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
