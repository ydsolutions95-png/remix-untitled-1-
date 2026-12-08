import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  Edit3,
  Folder,
  FolderOpen,
  GitBranch,
  Lock,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { ORG_ID } from '../data/seedData';
import { saveMasterRecord, softDeleteRecord } from '../services/erpService';
import { AccountCategory, AccountNature, ChartAccount, LinkedEntityType } from '../types/accounting';
import { formatNum, generateId, roundMoney } from '../utils/format';
import { SearchableSelect } from './SearchableSelect';

const LINK_LABELS: Record<LinkedEntityType, string> = {
  none: 'حساب عام مستقل',
  cashbox: 'الصناديق والنقدية',
  customer: 'ذمم العملاء والتجار',
  supplier: 'ذمم الموردين والأمانات',
  broker: 'سلف وعهد الدلالين',
  commission: 'إيرادات العمولة',
  fees: 'المصروفات والرسوم المستحقة',
  loans: 'قروض وسلف المزارعين',
  inventory: 'المخزون',
  commercial_supplier: 'ذمم الموردين التجاريين',
  grni: 'وسيط استلام البضائع (GRNI)',
  commercial_sales: 'إيرادات المبيعات التجارية',
  cogs: 'تكلفة البضاعة المباعة (COGS)',
  inventory_variance: 'فروقات الجرد وتلف المخزون',
};

export const ChartOfAccountsTree: React.FC = () => {
  const {
    chartAccounts,
    accountGroups,
    journalEntries,
    vouchers,
    userProfile,
    activeOrgId,
    isOnline,
    isOfflineSession,
    saveWithOfflineFallback,
    can,
    notify,
  } = useErp();
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<ChartAccount | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ChartAccount | null>(null);
  const [delReason, setDelReason] = useState('');

  // Compute net balance per leaf account from opening + posted journal entries
  const accountBalances = useMemo(() => {
    const map = new Map<string, number>();
    for (const acc of chartAccounts) {
      map.set(acc.id, Number(acc.openingBalance) || 0);
    }
    for (const je of journalEntries.filter((j) => j.status === 'posted')) {
      for (const line of je.lines) {
        const rate = line.exchangeRate || je.exchangeRate || 1;
        const delta = (Number(line.debit) - Number(line.credit)) * rate;
        const acc = chartAccounts.find((a) => a.id === line.accountId || a.code === line.accountCode);
        if (acc) {
          const sign = acc.nature === 'مدين' ? 1 : -1;
          map.set(acc.id, roundMoney((map.get(acc.id) || 0) + delta * sign));
        }
      }
    }
    return map;
  }, [chartAccounts, journalEntries]);

  // Rollup balance for parent groups
  const getSubtreeBalance = (accId: string): number => {
    const children = chartAccounts.filter((a) => a.parentId === accId);
    if (children.length === 0) return accountBalances.get(accId) || 0;
    return roundMoney(children.reduce((sum, ch) => sum + getSubtreeBalance(ch.id), 0));
  };

  const hasJournalActivity = (acc: ChartAccount) =>
    journalEntries.some((je) => je.lines.some((l) => l.accountId === acc.id || l.accountCode === acc.code)) ||
    vouchers.some((v) => !v.deletedAt && v.partyType === 'account' && v.partyId === acc.id);

  const openNew = (parent: ChartAccount | null) => {
    const defaultGroup = parent
      ? accountGroups.find((g) => g.id === parent.groupId) || accountGroups[0]
      : accountGroups[0];
    const siblingCount = chartAccounts.filter((a) => a.parentId === (parent?.id || null)).length;
    const suggestedCode = parent ? `${parent.code}${String(siblingCount + 1).padStart(2, '0')}` : String((siblingCount + 1) * 1000);

    setEditing({
      id: generateId('acc'),
      code: suggestedCode,
      name: '',
      parentId: parent?.id || null,
      groupId: parent?.groupId || defaultGroup?.id || 'ag_1',
      category: parent?.category || defaultGroup?.category || 'أصول',
      nature: parent?.nature || defaultGroup?.nature || 'مدين',
      isGroup: false,
      isSystem: false,
      openingBalance: 0,
      linkedEntity: 'none',
      orgId: activeOrgId || ORG_ID,
      createdBy: userProfile?.uid || '',
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.name.trim()) return;
    try {
      const isNew = !chartAccounts.some((a) => a.id === editing.id);
      const scoped: ChartAccount = { ...editing, orgId: activeOrgId };
      const { savedOffline } = await saveWithOfflineFallback({
        onlineAction: () => saveMasterRecord('chart_accounts', scoped, isNew),
        offlineDraft: {
          idempotencyKey: `mst_chart_accounts_${scoped.id}`,
          orgId: activeOrgId,
          entityType: 'master',
          collectionName: 'chart_accounts',
          title: `حساب: ${scoped.code} - ${scoped.name}`,
          payload: scoped,
          isNew,
          createdAt: new Date().toISOString(),
          syncStatus: 'pending',
        },
      });
      notify(
        savedOffline ? 'info' : 'success',
        savedOffline
          ? `تم حفظ الحساب "${scoped.name}" محلياً للمزامنة عند الاتصال.`
          : `تم حفظ الحساب "${scoped.name}"`
      );
      setEditing(null);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حفظ الحساب');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    if (!isOnline || isOfflineSession) {
      notify('warning', 'حذف الحسابات يتطلب اتصالاً بالإنترنت وتسجيل الدخول السحابي.');
      setDeleteTarget(null);
      return;
    }
    const hasKids = chartAccounts.some((a) => a.parentId === deleteTarget.id);
    if (deleteTarget.isSystem) {
      notify('error', 'لا يمكن حذف حساب نظامي أساسي.');
      setDeleteTarget(null);
      return;
    }
    if (hasKids) {
      notify('error', 'لا يمكن حذف حساب أب يحتوي على حسابات فرعية.');
      setDeleteTarget(null);
      return;
    }
    if (hasJournalActivity(deleteTarget)) {
      notify('error', 'لا يمكن حذف حساب يحتوي على حركات قيود محاسبية.');
      setDeleteTarget(null);
      return;
    }
    try {
      await softDeleteRecord('chart_accounts', deleteTarget.id, delReason || 'حذف من دليل الحسابات', `${deleteTarget.code} - ${deleteTarget.name}`);
      notify('success', `تم نقل الحساب ${deleteTarget.name} إلى سلة المحذوفات`);
      setDeleteTarget(null);
      setDelReason('');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر حذف الحساب');
    }
  };

  const toggleExpand = (id: string) => {
    setExpanded((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }));
  };

  const renderTree = (parentId: string | null, depth: number): React.ReactNode => {
    const items = chartAccounts
      .filter((a) => a.parentId === parentId)
      .sort((a, b) => a.code.localeCompare(b.code));

    return items.map((acc) => {
      const children = chartAccounts.filter((c) => c.parentId === acc.id);
      const isExp = expanded[acc.id] ?? true;
      const matchesSearch =
        !search.trim() || acc.name.includes(search.trim()) || acc.code.includes(search.trim());
      const childMatch = children.some((c) => c.name.includes(search.trim()) || c.code.includes(search.trim()));
      if (search.trim() && !matchesSearch && !childMatch && depth === 0) return null;

      const bal = getSubtreeBalance(acc.id);

      return (
        <React.Fragment key={acc.id}>
          <tr className={`hover:bg-slate-50 dark:hover:bg-[#192723] ${acc.isGroup ? 'bg-slate-50/70 dark:bg-[#192723]/70 font-semibold' : ''}`}>
            <td className="px-4 py-2.5">
              <div className="flex items-center gap-1.5" style={{ paddingRight: `${depth * 22}px` }}>
                {children.length > 0 || acc.isGroup ? (
                  <button
                    type="button"
                    onClick={() => toggleExpand(acc.id)}
                    className="p-0.5 text-slate-500 dark:text-[#8fa59d] hover:text-slate-900 dark:hover:text-[#e6ede9]"
                  >
                    {isExp ? <ChevronDown className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
                  </button>
                ) : (
                  <span className="w-5 inline-block" />
                )}
                {acc.isGroup ? (
                  isExp ? <FolderOpen className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" /> : <Folder className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                ) : (
                  <GitBranch className="w-3.5 h-3.5 text-teal-600 dark:text-emerald-400 shrink-0" />
                )}
                <span className="font-mono text-xs text-slate-500 dark:text-[#8fa59d] ml-1.5">{acc.code}</span>
                <span className="text-slate-900 dark:text-[#e6ede9]">{acc.name}</span>
                {acc.isSystem && (
                  <span title="حساب نظامي محمي">
                    <Lock className="w-3.5 h-3.5 text-slate-400 dark:text-[#738a82] mr-1" />
                  </span>
                )}
              </div>
            </td>
            <td className="px-4 py-2.5 text-slate-600 dark:text-[#a8bcb4] text-xs">{acc.category}</td>
            <td className="px-4 py-2.5 text-center text-xs text-slate-700 dark:text-[#c7d5cf]">{acc.nature}</td>
            <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-[#a8bcb4]">{LINK_LABELS[acc.linkedEntity]}</td>
            <td className="px-4 py-2.5 text-left font-mono text-sm tabular-nums text-slate-900 dark:text-[#e6ede9]">
              {formatNum(bal)}
            </td>
            <td className="px-4 py-2.5 text-center">
              <div className="inline-flex items-center gap-2">
                {can('create') && acc.isGroup && (
                  <button
                    onClick={() => openNew(acc)}
                    className="text-teal-700 dark:text-emerald-400 hover:text-teal-900 dark:hover:text-emerald-300 text-xs font-medium inline-flex items-center gap-0.5"
                    title="إضافة حساب فرعي"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    فرعي
                  </button>
                )}
                {can('update') && (
                  <button onClick={() => setEditing(acc)} className="text-slate-600 dark:text-[#a8bcb4] hover:text-teal-700 dark:hover:text-emerald-400" title="تعديل">
                    <Edit3 className="w-4 h-4" />
                  </button>
                )}
                {can('delete') && !acc.isSystem && children.length === 0 && (
                  <button onClick={() => setDeleteTarget(acc)} className="text-slate-500 dark:text-[#8fa59d] hover:text-rose-600 dark:hover:text-rose-400" title="حذف">
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </td>
          </tr>
          {isExp && renderTree(acc.id, depth + 1)}
        </React.Fragment>
      );
    });
  };

  return (
    <div className="space-y-4">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 dark:text-[#738a82] absolute right-3 top-2.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث برمز أو اسم الحساب..."
            className="w-full pr-9 pl-3 py-2 text-sm bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-300 dark:border-[#324942] rounded-lg outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>
        {can('create') && (
          <button
            onClick={() => openNew(null)}
            className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 text-white text-sm font-medium rounded-lg hover:bg-teal-800 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            إضافة حساب رئيسي
          </button>
        )}
      </div>

      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
            <tr>
              <th className="px-4 py-3 text-right font-semibold">الشجرة المحاسبية</th>
              <th className="px-4 py-3 text-right font-semibold">التصنيف</th>
              <th className="px-4 py-3 text-center font-semibold">الطبيعة</th>
              <th className="px-4 py-3 text-right font-semibold">الربط التشغيلي</th>
              <th className="px-4 py-3 text-left font-semibold">الرصيد الحالي</th>
              <th className="px-4 py-3 text-center font-semibold">إجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">{renderTree(null, 0)}</tbody>
        </table>
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl w-full max-w-lg p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <h3 className="font-bold text-slate-900 dark:text-[#e6ede9]">بطاقة الحساب المحاسبي</h3>
              <button type="button" onClick={() => setEditing(null)} className="text-slate-400 dark:text-[#738a82] hover:text-slate-700 dark:hover:text-[#e6ede9]"><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">رقم الحساب</label>
                <input required value={editing.code} onChange={(e) => setEditing({ ...editing, code: e.target.value })} className="w-full bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm font-mono" />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">اسم الحساب</label>
                <input required value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className="w-full bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">الحساب الأب</label>
                <SearchableSelect
                  value={editing.parentId || ''}
                  onChange={(val) => setEditing({ ...editing, parentId: val || null })}
                  options={[
                    { value: '', label: '— حساب رئيسي (جذر) —' },
                    ...chartAccounts
                      .filter((a) => a.isGroup && a.id !== editing.id)
                      .map((g) => ({
                        value: g.id,
                        label: `${g.code} - ${g.name}`,
                        keywords: `${g.code} ${g.name}`,
                      })),
                  ]}
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">التصنيف</label>
                <SearchableSelect
                  value={editing.category}
                  onChange={(val) => setEditing({ ...editing, category: val as AccountCategory })}
                  options={(['أصول', 'التزامات', 'حقوق ملكية', 'إيرادات', 'مصروفات'] as AccountCategory[]).map((c) => ({
                    value: c,
                    label: c,
                  }))}
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">الطبيعة</label>
                <SearchableSelect
                  value={editing.nature}
                  onChange={(val) => setEditing({ ...editing, nature: val as AccountNature })}
                  options={[
                    { value: 'مدين', label: 'مدين' },
                    { value: 'دائن', label: 'دائن' },
                  ]}
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">الربط بالوحدات</label>
                <SearchableSelect
                  value={editing.linkedEntity}
                  onChange={(val) => setEditing({ ...editing, linkedEntity: val as LinkedEntityType })}
                  options={Object.entries(LINK_LABELS).map(([k, lbl]) => ({
                    value: k,
                    label: lbl,
                  }))}
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-[#a8bcb4] mb-1">الرصيد الافتتاحي</label>
                <input type="number" value={editing.openingBalance} onChange={(e) => setEditing({ ...editing, openingBalance: Number(e.target.value) })} className="w-full bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm tabular-nums" />
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-[#c7d5cf] cursor-pointer">
                  <input type="checkbox" checked={editing.isGroup} onChange={(e) => setEditing({ ...editing, isGroup: e.target.checked })} />
                  <span>حساب رئيسي تجميعي</span>
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 text-sm border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg">إلغاء</button>
              <button type="submit" className="px-5 py-2 text-sm bg-teal-700 text-white rounded-lg hover:bg-teal-800">حفظ الحساب</button>
            </div>
          </form>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl w-full max-w-md p-5 space-y-4">
            <h3 className="font-bold text-slate-900 dark:text-[#e6ede9]">حذف حساب: {deleteTarget.name}</h3>
            <input value={delReason} onChange={(e) => setDelReason(e.target.value)} placeholder="سبب الحذف..." className="w-full bg-paper text-slate-900 dark:text-[#e6ede9] border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-2 text-sm" />
            <div className="flex justify-end gap-2">
              <button onClick={() => setDeleteTarget(null)} className="px-4 py-2 text-sm border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg">إلغاء</button>
              <button onClick={handleConfirmDelete} className="px-4 py-2 text-sm bg-rose-600 text-white rounded-lg">تأكيد الحذف</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
