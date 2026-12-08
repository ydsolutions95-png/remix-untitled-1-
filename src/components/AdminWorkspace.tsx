import React, { useCallback, useEffect, useState } from 'react';
import { sendPasswordResetEmail } from 'firebase/auth';
import {
  ArchiveRestore,
  Building2,
  CalendarClock,
  Check,
  Database,
  DatabaseBackup,
  Download,
  GitBranch,
  KeyRound,
  Lock,
  MapPin,
  Play,
  Plus,
  RefreshCw,
  Shield,
  Sprout,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { auth } from '../lib/firebase';
import {
  changeOwnPostgresPassword,
  createCompanyWithBootstrap,
  exportFullBackupJson,
  hardDeleteRecord,
  MIGRATION_DEFINITIONS,
  resetPostgresUserPassword,
  restoreDeletedRecord,
  restoreFullBackupJson,
  saveBranch,
  savePostgresUserAccount,
  updateUserRoleOrStatus,
} from '../services/erpService';
import {
  deleteScheduledBackup,
  downloadScheduledBackup,
  getEffectiveBackupSchedule,
  listScheduledBackups,
  restoreScheduledBackup,
  runScheduledBackupNow,
  updateBackupScheduleConfig,
} from '../services/scheduledBackup';
import {
  DomainPermission,
  ScheduledBackupConfig,
  ScheduledBackupFrequency,
  ScheduledBackupRecord,
  UserProfile,
  UserRole,
  UserStatus,
} from '../types/accounting';
import {
  ALL_ACTIONS,
  ALL_DOMAIN_PERMISSIONS,
  ALL_ROLES,
  PERMISSION_CATEGORY_LABELS,
  PermissionCategory,
  ROLE_DOMAIN_PERMISSIONS,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
} from '../utils/rbac';
import {
  computeNextBackupRunAt,
  formatDateTimeSlash,
  formatNum,
  generateUuid,
  normalizeBackupSchedule,
} from '../utils/format';
import { PaginationControls, usePagination } from './PaginationControls';
import { SearchableSelect } from './SearchableSelect';

export const AdminWorkspace: React.FC<{ section: 'recycle-bin' | 'users-rbac' | 'backup' }> = ({ section }) => {
  const {
    allDeletedRecords,
    usersList,
    auditLogs,
    activeOrgId,
    activeBranchId,
    activeCompany,
    companies,
    branches,
    schemaMigrations,
    switchCompany,
    runMigrationsNow,
    currencies,
    measureUnits,
    produceItems,
    supplierGroups,
    customerGroups,
    accountGroups,
    chartAccounts,
    cashboxes,
    farmers,
    customers,
    brokers,
    consignments,
    inventoryMovements,
    invoices,
    loans,
    settlements,
    vouchers,
    cashboxClosures,
    journalEntries,
    warehouses,
    warehouseLocations,
    productUnitConversions,
    inventoryCostLayers,
    stockReservations,
    stockTransfers,
    stockCounts,
    inventoryAdjustments,
    ownershipConversions,
    purchaseRequests,
    purchaseOrders,
    goodsReceipts,
    purchaseInvoices,
    purchaseReturns,
    supplierNotes,
    salesQuotations,
    salesOrders,
    salesDeliveries,
    commercialSalesInvoices,
    salesReturns,
    documentSequences,
    isOnline,
    isOfflineSession,
    isPostgresSession,
    userProfile,
    systemSettings,
    loadDemoData,
    can,
    notify,
  } = useErp();

  const isCloudConnected = isOnline && !isOfflineSession;

  const [usersSubTab, setUsersSubTab] = useState<'users' | 'matrix' | 'audit' | 'tenants'>('users');
  const [matrixCategory, setMatrixCategory] = useState<PermissionCategory>('general');
  const [busy, setBusy] = useState(false);

  // Req #5: Password reset & PostgreSQL user management states
  const [selfPwdModalOpen, setSelfPwdModalOpen] = useState(false);
  const [selfCurrentPwd, setSelfCurrentPwd] = useState('');
  const [selfNewPwd, setSelfNewPwd] = useState('');
  const [selfConfirmPwd, setSelfConfirmPwd] = useState('');

  const [createUserModalOpen, setCreateUserModalOpen] = useState(false);
  const [newUserForm, setNewUserForm] = useState<{
    displayName: string;
    email: string;
    phone: string;
    branch: string;
    role: UserRole;
    status: UserStatus;
    password: string;
  }>({
    displayName: '',
    email: '',
    phone: '',
    branch: 'الوكالة',
    role: 'ACCOUNTANT',
    status: 'active',
    password: '',
  });

  const [resetTargetUser, setResetTargetUser] = useState<UserProfile | null>(null);
  const [resetNewPwd, setResetNewPwd] = useState('');
  const [resetConfirmPwd, setResetConfirmPwd] = useState('');

  // Granular branch / warehouse / discount / approval / custom domain permissions modal
  const [editingAccessUser, setEditingAccessUser] = useState<UserProfile | null>(null);
  const [accessBranchIds, setAccessBranchIds] = useState<string[]>([]);
  const [accessWarehouseIds, setAccessWarehouseIds] = useState<string[]>([]);
  const [accessMaxDiscount, setAccessMaxDiscount] = useState<string>('');
  const [accessMaxApproval, setAccessMaxApproval] = useState<string>('');
  const [accessCustomPerms, setAccessCustomPerms] = useState<DomainPermission[]>([]);
  const [accessPermCategory, setAccessPermCategory] = useState<PermissionCategory>('general');

  // Req #25: Scheduled Backup state & history
  const [scheduleForm, setScheduleForm] = useState<ScheduledBackupConfig>(() =>
    getEffectiveBackupSchedule(activeOrgId, systemSettings.backupSchedule)
  );
  const [scheduledBackups, setScheduledBackups] = useState<ScheduledBackupRecord[]>([]);
  const [backupsLoading, setBackupsLoading] = useState(false);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    setScheduleForm(getEffectiveBackupSchedule(activeOrgId, systemSettings.backupSchedule));
  }, [activeOrgId, systemSettings.backupSchedule]);

  const refreshScheduledBackups = useCallback(async () => {
    setBackupsLoading(true);
    try {
      const list = await listScheduledBackups(activeOrgId);
      setScheduledBackups(list);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'تعذر جلب سجل النسخ الاحتياطي المجدولة');
    } finally {
      setBackupsLoading(false);
    }
  }, [activeOrgId, notify]);

  useEffect(() => {
    if (section === 'backup') {
      void refreshScheduledBackups();
    }
  }, [section, refreshScheduledBackups]);

  const recyclePagination = usePagination(allDeletedRecords, 25);
  const auditPagination = usePagination(auditLogs, 25);

  // New Company Form State
  const [newCompanyName, setNewCompanyName] = useState('');
  const [newCompanyCode, setNewCompanyCode] = useState('');
  const [newCompanyTaxNo, setNewCompanyTaxNo] = useState('');
  const [newCompanyCurrency, setNewCompanyCurrency] = useState('YER');
  const [newCompanyBranchName, setNewCompanyBranchName] = useState('الفرع الرئيسي');
  const [newCompanyCity, setNewCompanyCity] = useState('');

  // New Branch Form State
  const [newBranchCode, setNewBranchCode] = useState('');
  const [newBranchName, setNewBranchName] = useState('');
  const [newBranchCity, setNewBranchCity] = useState('');
  const [newBranchWarehouse, setNewBranchWarehouse] = useState('');

  const downloadFile = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (section === 'recycle-bin') {
    return (
      <div className="space-y-4">
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4">
          <h2 className="font-bold text-slate-900 dark:text-[#e6ede9]">سلة المحذوفات</h2>
          <p className="text-xs text-slate-500 dark:text-[#8fa59d] mt-0.5">
            جميع السجلات المحذوفة منطقياً محفوظة هنا ويمكن استرجاعها، كما يمنع الحذف النهائي للمستندات المرحلة أو المعكوسة
          </p>
        </div>

        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
              <tr>
                <th className="px-4 py-3 text-right">نوع السجل</th>
                <th className="px-4 py-3 text-right">البيان</th>
                <th className="px-4 py-3 text-right">تاريخ الحذف</th>
                <th className="px-4 py-3 text-right">سبب الحذف</th>
                <th className="px-4 py-3 text-center">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
              {recyclePagination.paginatedItems.map((rec) => (
                <tr key={`${rec.collectionName}_${rec.id}`} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                  <td className="px-4 py-3 text-xs font-mono text-slate-500 dark:text-[#8fa59d]">{rec.collectionName}</td>
                  <td className="px-4 py-3 font-medium text-slate-900 dark:text-[#e6ede9]">{rec.label}</td>
                  <td className="px-4 py-3 text-xs tabular-nums text-slate-600 dark:text-[#a8bcb4]">{formatDateTimeSlash(rec.deletedAt)}</td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-[#a8bcb4]">{rec.deletionReason}</td>
                  <td className="px-4 py-3 text-center">
                    <div className="inline-flex items-center gap-3">
                      {can('restore') && (
                        <button
                          onClick={async () => {
                            if (!isCloudConnected) {
                              notify('warning', 'استرجاع السجلات المحذوفة يتطلب الاتصال بالإنترنت وتسجيل الدخول');
                              return;
                            }
                            try {
                              await restoreDeletedRecord(rec.collectionName, rec.id, rec.label);
                              notify('success', `تم استرجاع "${rec.label}" بنجاح`);
                            } catch (err) {
                              notify('error', err instanceof Error ? err.message : 'تعذر استرجاع السجل');
                            }
                          }}
                          className="inline-flex items-center gap-1 text-xs text-teal-700 dark:text-emerald-400 hover:underline font-medium cursor-pointer"
                        >
                          <ArchiveRestore className="w-3.5 h-3.5" />
                          استرجاع
                        </button>
                      )}
                      {can('hard_delete') && (
                        <button
                          onClick={async () => {
                            if (!isCloudConnected) {
                              notify('warning', 'الحذف النهائي يتطلب الاتصال بالإنترنت وتسجيل الدخول');
                              return;
                            }
                            try {
                              await hardDeleteRecord(rec.collectionName, rec.id, rec.label);
                              notify('success', `تم الحذف النهائي للسجل "${rec.label}"`);
                            } catch (err) {
                              notify('error', err instanceof Error ? err.message : 'تعذر الحذف النهائي');
                            }
                          }}
                          className="inline-flex items-center gap-1 text-xs text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          حذف نهائي
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {allDeletedRecords.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-12 text-center text-slate-400 dark:text-[#738a82]">سلة المحذوفات فارغة</td>
                </tr>
              )}
            </tbody>
          </table>
          <PaginationControls
            page={recyclePagination.page}
            pageSize={recyclePagination.pageSize}
            totalItems={recyclePagination.totalItems}
            totalPages={recyclePagination.totalPages}
            onPageChange={recyclePagination.setPage}
            onPageSizeChange={recyclePagination.setPageSize}
          />
        </div>
      </div>
    );
  }

  if (section === 'users-rbac') {
    return (
      <div className="space-y-4">
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-teal-700 dark:text-emerald-400" />
            <div>
              <h2 className="font-bold text-slate-900 dark:text-[#e6ede9]">المستخدمون ومصفوفة الصلاحيات وسجل التدقيق</h2>
              <p className="text-xs text-slate-500 dark:text-[#8fa59d]">19 دوراً وظيفياً × 14 صلاحية تشغيلية مع صلاحيات تجارية تفصيلية وسجل تدقيق غير قابل للتعديل</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-[#192723] p-1 rounded-lg">
            <button onClick={() => setUsersSubTab('users')} className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${usersSubTab === 'users' ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs' : 'text-slate-600 dark:text-[#a8bcb4]'}`}>المستخدمون ({usersList.length})</button>
            <button onClick={() => setUsersSubTab('tenants')} className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${usersSubTab === 'tenants' ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs' : 'text-slate-600 dark:text-[#a8bcb4]'}`}>الشركات والفروع والترحيلات ({companies.length})</button>
            <button onClick={() => setUsersSubTab('matrix')} className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${usersSubTab === 'matrix' ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs' : 'text-slate-600 dark:text-[#a8bcb4]'}`}>مصفوفة الصلاحيات</button>
            <button onClick={() => setUsersSubTab('audit')} className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${usersSubTab === 'audit' ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs' : 'text-slate-600 dark:text-[#a8bcb4]'}`}>سجل التدقيق ({auditLogs.length})</button>
          </div>
        </div>

        {usersSubTab === 'users' && (
          <div className="space-y-3">
            <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-600 dark:text-[#a8bcb4]">
                {isPostgresSession
                  ? 'وضع PostgreSQL نشط: يمكن للمدير إنشاء مستخدمين وتعيين كلمات المرور وإعادة تعيينها مباشرة، كما يمكن لكل مستخدم تغيير كلمة مروره.'
                  : 'وضع Firebase السحابي: يتم إرسال رابط إعادة تعيين كلمة المرور عبر البريد الإلكتروني المسجل للمستخدم.'}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {isPostgresSession && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelfCurrentPwd('');
                      setSelfNewPwd('');
                      setSelfConfirmPwd('');
                      setSelfPwdModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-[#324942] bg-paper text-slate-800 dark:text-[#dce5e0] text-xs font-semibold rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer whitespace-nowrap"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    تغيير كلمة مروري
                  </button>
                )}
                {can('manage') && isPostgresSession && (
                  <button
                    type="button"
                    onClick={() => setCreateUserModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    إضافة مستخدم جديد
                  </button>
                )}
              </div>
            </div>

            <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                  <tr>
                    <th className="px-4 py-3 text-right">المستخدم</th>
                    <th className="px-4 py-3 text-right">البريد الإلكتروني</th>
                    <th className="px-4 py-3 text-right">الفرع</th>
                    <th className="px-4 py-3 text-right">الدور الوظيفي</th>
                    <th className="px-4 py-3 text-center">الحالة</th>
                    {can('manage') && <th className="px-4 py-3 text-center">النطاق والصلاحيات</th>}
                    {can('manage') && <th className="px-4 py-3 text-center">كلمة المرور</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                  {usersList.map((u) => (
                    <tr key={u.uid}>
                      <td className="px-4 py-3 font-medium text-slate-900 dark:text-[#e6ede9]">
                        {u.displayName}
                        {userProfile?.uid === u.uid && (
                          <span className="mr-2 text-[11px] font-semibold text-teal-700 dark:text-emerald-400">(أنت)</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs font-mono text-slate-600 dark:text-[#a8bcb4]">{u.email || '—'}</td>
                      <td className="px-4 py-3 text-slate-600 dark:text-[#a8bcb4] text-xs">{u.branch || 'الوكالة الرئيسية'}</td>
                      <td className="px-4 py-3">
                        <div className="min-w-[160px]">
                          <SearchableSelect
                            variant="compact"
                            disabled={!can('manage')}
                            value={u.role}
                            onChange={(val) => {
                              if (!isCloudConnected) {
                                notify('warning', 'تعديل صلاحيات المستخدمين يتطلب الاتصال بالإنترنت وتسجيل الدخول');
                                return;
                              }
                              void updateUserRoleOrStatus(u.uid, { role: val as UserRole })
                                .then(() => notify('success', `تم تحديث دور ${u.displayName}`))
                                .catch((err) => notify('error', err instanceof Error ? err.message : 'تعذر تحديث دور المستخدم'));
                            }}
                            options={ALL_ROLES.map((r) => ({
                              value: r,
                              label: ROLE_LABELS[r],
                            }))}
                          />
                        </div>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <div className="min-w-[120px]">
                          <SearchableSelect
                            variant="compact"
                            disabled={!can('manage')}
                            value={u.status}
                            onChange={(val) => {
                              if (!isCloudConnected) {
                                notify('warning', 'تعديل حالة المستخدمين يتطلب الاتصال بالإنترنت وتسجيل الدخول');
                                return;
                              }
                              void updateUserRoleOrStatus(u.uid, { status: val as UserStatus })
                                .then(() => notify('success', `تم تحديث حالة ${u.displayName}`))
                                .catch((err) => notify('error', err instanceof Error ? err.message : 'تعذر تحديث حالة المستخدم'));
                            }}
                            options={[
                              { value: 'active', label: 'نشط' },
                              { value: 'inactive', label: 'غير نشط' },
                              { value: 'suspended', label: 'موقوف' },
                            ]}
                          />
                        </div>
                      </td>
                      {can('manage') && (
                        <td className="px-4 py-3 text-center">
                          <button
                            type="button"
                            disabled={busy || !isCloudConnected}
                            onClick={() => {
                              setEditingAccessUser(u);
                              setAccessBranchIds(u.allowedBranchIds || []);
                              setAccessWarehouseIds(u.allowedWarehouseIds || []);
                              setAccessMaxDiscount(
                                typeof u.maxDiscountPercent === 'number' ? String(u.maxDiscountPercent) : ''
                              );
                              setAccessMaxApproval(
                                typeof u.maxApprovalAmount === 'number' ? String(u.maxApprovalAmount) : ''
                              );
                              setAccessCustomPerms(u.customPermissions || []);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-md hover:bg-slate-50 dark:hover:bg-[#192723] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                          >
                            <Shield className="w-3.5 h-3.5 text-teal-700 dark:text-emerald-400" />
                            نطاق وحدود
                          </button>
                        </td>
                      )}
                      {can('manage') && (
                        <td className="px-4 py-3 text-center">
                          <button
                            type="button"
                            disabled={busy || !isCloudConnected}
                            onClick={async () => {
                              if (isPostgresSession) {
                                setResetNewPwd('');
                                setResetConfirmPwd('');
                                setResetTargetUser(u);
                                return;
                              }
                              if (!u.email) {
                                notify('warning', 'لا يوجد بريد إلكتروني مسجل لهذا المستخدم لإرسال رابط الاستعادة.');
                                return;
                              }
                              setBusy(true);
                              try {
                                await sendPasswordResetEmail(auth, u.email);
                                notify('success', `تم إرسال رابط إعادة تعيين كلمة المرور إلى ${u.email}`);
                              } catch (err) {
                                notify('error', err instanceof Error ? err.message : 'تعذر إرسال رابط إعادة تعيين كلمة المرور');
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold border border-slate-300 dark:border-[#324942] text-teal-800 dark:text-emerald-300 rounded-md hover:bg-slate-50 dark:hover:bg-[#192723] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            إعادة تعيين كلمة المرور
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {usersSubTab === 'matrix' && (() => {
          const catActions = ALL_ACTIONS.filter((a) => a.category === matrixCategory);
          const catDomainPerms = ALL_DOMAIN_PERMISSIONS.filter((p) => p.category === matrixCategory);
          return (
            <div className="space-y-3">
              <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['general', 'consignment', 'commercial'] as PermissionCategory[]).map((cat) => {
                    const count =
                      ALL_ACTIONS.filter((a) => a.category === cat).length +
                      ALL_DOMAIN_PERMISSIONS.filter((p) => p.category === cat).length;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setMatrixCategory(cat)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
                          matrixCategory === cat
                            ? 'bg-teal-700 text-white shadow-xs'
                            : 'bg-slate-100 dark:bg-[#192723] text-slate-700 dark:text-[#c7d5cf] hover:bg-slate-200 dark:hover:bg-[#20332d]'
                        }`}
                      >
                        {PERMISSION_CATEGORY_LABELS[cat]} ({count})
                      </button>
                    );
                  })}
                </div>
                <span className="text-[11px] text-slate-500 dark:text-[#8fa59d] px-2">
                  الصلاحيات التشغيلية والتفصيلية الافتراضية لكل دور وظيفي
                </span>
              </div>

              <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf]">
                    <tr>
                      <th className="px-3 py-2.5 text-right font-bold sticky right-0 bg-slate-50 dark:bg-[#192723] z-10 min-w-[150px]">الدور الوظيفي</th>
                      {catActions.map((act) => (
                        <th key={act.key} className="px-2.5 py-2.5 text-center whitespace-nowrap font-bold text-teal-800 dark:text-emerald-300">
                          {act.label}
                        </th>
                      ))}
                      {catDomainPerms.map((perm) => (
                        <th key={perm.key} className="px-2.5 py-2.5 text-center whitespace-nowrap font-medium" title={`${perm.group}: ${perm.label}`}>
                          <div className="text-[10px] text-slate-400 dark:text-[#738a82]">{perm.group}</div>
                          <div>{perm.label}</div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                    {ALL_ROLES.map((role) => (
                      <tr key={role} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                        <td className="px-3 py-2 font-semibold text-slate-900 dark:text-[#e6ede9] sticky right-0 bg-paper z-10 whitespace-nowrap">{ROLE_LABELS[role]}</td>
                        {catActions.map((act) => {
                          const allowed = ROLE_PERMISSIONS[role].includes(act.key);
                          return (
                            <td key={act.key} className="px-2.5 py-2 text-center">
                              {allowed ? <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 inline" /> : <span className="text-slate-300 dark:text-[#415952]">—</span>}
                            </td>
                          );
                        })}
                        {catDomainPerms.map((perm) => {
                          const allowed = (ROLE_DOMAIN_PERMISSIONS[role] || []).includes(perm.key);
                          return (
                            <td key={perm.key} className="px-2.5 py-2 text-center">
                              {allowed ? <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 inline" /> : <span className="text-slate-300 dark:text-[#415952]">—</span>}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })()}

        {usersSubTab === 'tenants' && (
          <div className="space-y-4">
            {/* Companies & Tenant Isolation */}
            <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Building2 className="w-5 h-5 text-teal-700 dark:text-emerald-400" />
                  <div>
                    <h3 className="font-bold text-slate-900 dark:text-[#e6ede9] text-sm">الشركات المستقلة وعزل البيانات (Tenant Isolation)</h3>
                    <p className="text-xs text-slate-500 dark:text-[#8fa59d]">
                      لكل شركة معرف UUID مستقل ودليل حسابات وعملات وسجلات مالية معزولة تماماً عن بقية الشركات
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {companies.map((c) => {
                  const isActive = c.orgId === activeOrgId;
                  return (
                    <div
                      key={c.id}
                      className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                        isActive
                          ? 'border-teal-600 dark:border-emerald-500 bg-teal-50/40 dark:bg-emerald-950/20'
                          : 'border-slate-200 dark:border-[#263934] bg-slate-50 dark:bg-[#192723]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 dark:text-[#e6ede9] text-sm truncate">{c.name}</span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-[#8fa59d]">{c.code}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-[#8fa59d] font-mono truncate">
                        Tenant ID: {c.orgId}
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[11px] text-slate-600 dark:text-[#a8bcb4]">
                          العملة الافتراضية: <strong className="font-mono">{c.defaultCurrencyCode}</strong>
                        </span>
                        <button
                          type="button"
                          disabled={isActive}
                          onClick={() => switchCompany(c.orgId)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                            isActive
                              ? 'bg-teal-700 text-white cursor-default'
                              : 'border border-slate-300 dark:border-[#324942] bg-paper text-slate-800 dark:text-[#dce5e0] hover:bg-slate-100 dark:hover:bg-[#20332d]'
                          }`}
                        >
                          {isActive ? 'الشركة النشطة' : 'تبديل إليها'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {can('manage') && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!isCloudConnected) {
                      notify('warning', 'إنشاء شركة جديدة يتطلب الاتصال بالإنترنت وتسجيل الدخول');
                      return;
                    }
                    setBusy(true);
                    try {
                      const res = await createCompanyWithBootstrap({
                        name: newCompanyName,
                        code: newCompanyCode,
                        taxNo: newCompanyTaxNo,
                        defaultCurrencyCode: newCompanyCurrency,
                        mainBranchName: newCompanyBranchName,
                        mainBranchCity: newCompanyCity,
                      });
                      setNewCompanyName('');
                      setNewCompanyCode('');
                      setNewCompanyTaxNo('');
                      setNewCompanyCity('');
                      notify('success', `تم إنشاء الشركة المعزولة "${res.company.name}" وتهيئة فرعها ودليل حساباتها بنجاح`);
                      switchCompany(res.company.orgId);
                    } catch (err) {
                      notify('error', err instanceof Error ? err.message : 'تعذر إنشاء الشركة');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="pt-3 border-t border-slate-200 dark:border-[#263934] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end"
                >
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#a8bcb4] mb-1">اسم الشركة الجديدة</label>
                    <input
                      required
                      value={newCompanyName}
                      onChange={(e) => setNewCompanyName(e.target.value)}
                      placeholder="مثلاً: وكالة الخير الزراعية"
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 dark:border-[#324942] rounded-lg bg-paper text-slate-900 dark:text-[#e6ede9]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#a8bcb4] mb-1">رمز الشركة</label>
                    <input
                      required
                      value={newCompanyCode}
                      onChange={(e) => setNewCompanyCode(e.target.value)}
                      placeholder="COMP-02"
                      className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 dark:border-[#324942] rounded-lg bg-paper text-slate-900 dark:text-[#e6ede9]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#a8bcb4] mb-1">الرقم الضريبي</label>
                    <input
                      value={newCompanyTaxNo}
                      onChange={(e) => setNewCompanyTaxNo(e.target.value)}
                      placeholder="اختياري"
                      className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 dark:border-[#324942] rounded-lg bg-paper text-slate-900 dark:text-[#e6ede9]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#a8bcb4] mb-1">العملة الأساسية</label>
                    <SearchableSelect
                      variant="compact"
                      value={newCompanyCurrency}
                      onChange={(val) => setNewCompanyCurrency(val)}
                      options={[
                        { value: 'YER', label: 'YER - ريال يمني' },
                        { value: 'SAR', label: 'SAR - ريال سعودي' },
                        { value: 'USD', label: 'USD - دولار' },
                      ]}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#a8bcb4] mb-1">الفرع الرئيسي / المدينة</label>
                    <input
                      value={newCompanyBranchName}
                      onChange={(e) => setNewCompanyBranchName(e.target.value)}
                      placeholder="الفرع الرئيسي"
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 dark:border-[#324942] rounded-lg bg-paper text-slate-900 dark:text-[#e6ede9]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy || !isCloudConnected}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer h-[30px]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    إنشاء شركة معزولة
                  </button>
                </form>
              )}
            </div>

            {/* Branches for Active Company */}
            <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2.5">
                <MapPin className="w-5 h-5 text-teal-700 dark:text-emerald-400" />
                <div>
                  <h3 className="font-bold text-slate-900 dark:text-[#e6ede9] text-sm">
                    فروع الشركة النشطة ({activeCompany?.name || activeOrgId})
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-[#8fa59d]">
                    ربط العمليات المالية والمخزنية بالفرع المختار مع فرض تفرد رمز الفرع داخل الشركة
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-200 dark:border-[#263934] rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                    <tr>
                      <th className="px-3 py-2 text-right">الرمز</th>
                      <th className="px-3 py-2 text-right">اسم الفرع</th>
                      <th className="px-3 py-2 text-right">المدينة</th>
                      <th className="px-3 py-2 text-right">المستودع الافتراضي</th>
                      <th className="px-3 py-2 text-center">الحالة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                    {branches.map((br) => (
                      <tr key={br.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                        <td className="px-3 py-2 font-mono text-slate-600 dark:text-[#a8bcb4]">{br.code}</td>
                        <td className="px-3 py-2 font-semibold text-slate-900 dark:text-[#e6ede9]">
                          {br.name} {br.isMain ? '(رئيسي)' : ''}
                        </td>
                        <td className="px-3 py-2 text-slate-600 dark:text-[#a8bcb4]">{br.city || '—'}</td>
                        <td className="px-3 py-2 text-slate-600 dark:text-[#a8bcb4]">{br.warehouseName}</td>
                        <td className="px-3 py-2 text-center">
                          <button
                            type="button"
                            disabled={!can('manage') || !isCloudConnected || busy}
                            onClick={async () => {
                              setBusy(true);
                              try {
                                await saveBranch({ ...br, isActive: !br.isActive }, false);
                                notify('success', `تم ${br.isActive ? 'تعطيل' : 'تفعيل'} فرع ${br.name}`);
                              } catch (err) {
                                notify('error', err instanceof Error ? err.message : 'تعذر تحديث حالة الفرع');
                              } finally {
                                setBusy(false);
                              }
                            }}
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                              br.isActive
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50'
                                : 'bg-slate-100 dark:bg-[#192723] text-slate-500 border border-slate-200 dark:border-[#263934]'
                            }`}
                          >
                            {br.isActive ? 'نشط' : 'موقوف'}
                          </button>
                        </td>
                      </tr>
                    ))}
                    {branches.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-3 py-6 text-center text-slate-400">لا توجد فروع مسجلة بعد</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {can('manage') && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!isCloudConnected) {
                      notify('warning', 'إضافة فرع جديد يتطلب الاتصال بالإنترنت وتسجيل الدخول');
                      return;
                    }
                    setBusy(true);
                    try {
                      await saveBranch(
                        {
                          id: generateUuid(),
                          orgId: activeOrgId,
                          code: newBranchCode.trim().toUpperCase(),
                          name: newBranchName.trim(),
                          city: newBranchCity.trim(),
                          warehouseName: newBranchWarehouse.trim() || `مخزن ${newBranchName.trim()}`,
                          isMain: branches.length === 0,
                          isActive: true,
                        },
                        true
                      );
                      setNewBranchCode('');
                      setNewBranchName('');
                      setNewBranchCity('');
                      setNewBranchWarehouse('');
                      notify('success', 'تمت إضافة الفرع الجديد بنجاح');
                    } catch (err) {
                      notify('error', err instanceof Error ? err.message : 'تعذر إضافة الفرع');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end"
                >
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#a8bcb4] mb-1">رمز الفرع</label>
                    <input
                      required
                      value={newBranchCode}
                      onChange={(e) => setNewBranchCode(e.target.value)}
                      placeholder="BR-04"
                      className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 dark:border-[#324942] rounded-lg bg-paper text-slate-900 dark:text-[#e6ede9]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#a8bcb4] mb-1">اسم الفرع</label>
                    <input
                      required
                      value={newBranchName}
                      onChange={(e) => setNewBranchName(e.target.value)}
                      placeholder="فرع إب المركزي"
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 dark:border-[#324942] rounded-lg bg-paper text-slate-900 dark:text-[#e6ede9]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#a8bcb4] mb-1">المدينة</label>
                    <input
                      value={newBranchCity}
                      onChange={(e) => setNewBranchCity(e.target.value)}
                      placeholder="إب"
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 dark:border-[#324942] rounded-lg bg-paper text-slate-900 dark:text-[#e6ede9]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-[#a8bcb4] mb-1">المستودع</label>
                    <input
                      value={newBranchWarehouse}
                      onChange={(e) => setNewBranchWarehouse(e.target.value)}
                      placeholder="مستودع فرع إب"
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 dark:border-[#324942] rounded-lg bg-paper text-slate-900 dark:text-[#e6ede9]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy || !isCloudConnected}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer h-[30px]"
                  >
                    <GitBranch className="w-3.5 h-3.5" />
                    إضافة فرع
                  </button>
                </form>
              )}
            </div>

            {/* Schema Migrations */}
            <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Database className="w-5 h-5 text-teal-700 dark:text-emerald-400" />
                  <div>
                    <h3 className="font-bold text-slate-900 dark:text-[#e6ede9] text-sm">ترحيلات هيكل قاعدة البيانات (Schema Migrations)</h3>
                    <p className="text-xs text-slate-500 dark:text-[#8fa59d]">
                      ترقية السجلات التاريخية وضمان سلامة المراجع والفهارس والدقة العشرية للشركة النشطة
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy || !can('manage') || !isCloudConnected}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await runMigrationsNow();
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                  تشغيل الترحيلات المعلقة
                </button>
              </div>

              <div className="overflow-x-auto border border-slate-200 dark:border-[#263934] rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                    <tr>
                      <th className="px-3 py-2 text-right">الإصدار</th>
                      <th className="px-3 py-2 text-right">الاسم التقني للترحيل</th>
                      <th className="px-3 py-2 text-right">الوصف</th>
                      <th className="px-3 py-2 text-center">الحالة</th>
                      <th className="px-3 py-2 text-center">السجلات المحدثة</th>
                      <th className="px-3 py-2 text-right">تاريخ التطبيق</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                    {MIGRATION_DEFINITIONS.map((def) => {
                      const applied = schemaMigrations.find((m) => m.version === def.version);
                      return (
                        <tr key={def.version} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                          <td className="px-3 py-2 font-mono font-bold text-slate-900 dark:text-[#e6ede9]">v{def.version}</td>
                          <td className="px-3 py-2 font-mono text-slate-700 dark:text-[#c7d5cf]">{def.name}</td>
                          <td className="px-3 py-2 text-slate-600 dark:text-[#a8bcb4]">{def.description}</td>
                          <td className="px-3 py-2 text-center">
                            {applied ? (
                              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">مطبّق</span>
                            ) : (
                              <span className="text-amber-700 dark:text-amber-300 font-semibold">معلّق</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-center tabular-nums">{applied ? applied.affectedCount : '—'}</td>
                          <td className="px-3 py-2 font-mono text-slate-500 dark:text-[#8fa59d]">
                            {applied ? formatDateTimeSlash(applied.appliedAt) : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {usersSubTab === 'audit' && (
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <th className="px-3 py-2.5 text-right">المستخدم</th>
                  <th className="px-3 py-2.5 text-right">الإجراء</th>
                  <th className="px-3 py-2.5 text-right">الكيان</th>
                  <th className="px-3 py-2.5 text-right">الملخص</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {auditPagination.paginatedItems.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                    <td className="px-3 py-2 font-medium text-slate-900 dark:text-[#e6ede9]">{log.actorName || log.actorUid}</td>
                    <td className="px-3 py-2 font-mono text-teal-800 dark:text-emerald-300">{log.action}</td>
                    <td className="px-3 py-2 font-mono text-slate-500 dark:text-[#8fa59d]">{log.entityType}</td>
                    <td className="px-3 py-2 text-slate-700 dark:text-[#c7d5cf]">{log.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <PaginationControls
              page={auditPagination.page}
              pageSize={auditPagination.pageSize}
              totalItems={auditPagination.totalItems}
              totalPages={auditPagination.totalPages}
              onPageChange={auditPagination.setPage}
              onPageSizeChange={auditPagination.setPageSize}
            />
          </div>
        )}

        {/* Modal: Change Own PostgreSQL Password */}
        {selfPwdModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (selfNewPwd.length < 8) {
                  notify('error', 'يجب ألا تقل كلمة المرور الجديدة عن 8 أحرف.');
                  return;
                }
                if (selfNewPwd !== selfConfirmPwd) {
                  notify('error', 'كلمة المرور الجديدة وتأكيدها غير متطابقين.');
                  return;
                }
                setBusy(true);
                try {
                  await changeOwnPostgresPassword(selfCurrentPwd, selfNewPwd);
                  notify('success', 'تم تحديث كلمة مرورك بنجاح.');
                  setSelfPwdModalOpen(false);
                } catch (err) {
                  notify('error', err instanceof Error ? err.message : 'تعذر تغيير كلمة المرور');
                } finally {
                  setBusy(false);
                }
              }}
              className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl w-full max-w-md p-5 space-y-4 shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
                <h3 className="font-bold text-slate-900 dark:text-[#e6ede9]">تغيير كلمة المرور الحالية</h3>
                <button type="button" onClick={() => setSelfPwdModalOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-5 h-5" /></button>
              </div>
              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold mb-1">كلمة المرور الحالية</label>
                  <input type="password" required value={selfCurrentPwd} onChange={(e) => setSelfCurrentPwd(e.target.value)} className="w-full px-3 py-2 border border-slate-300 dark:border-[#324942] rounded-lg bg-paper" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">كلمة المرور الجديدة (8 أحرف على الأقل)</label>
                  <input type="password" required minLength={8} value={selfNewPwd} onChange={(e) => setSelfNewPwd(e.target.value)} className="w-full px-3 py-2 border border-slate-300 dark:border-[#324942] rounded-lg bg-paper" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">تأكيد كلمة المرور الجديدة</label>
                  <input type="password" required minLength={8} value={selfConfirmPwd} onChange={(e) => setSelfConfirmPwd(e.target.value)} className="w-full px-3 py-2 border border-slate-300 dark:border-[#324942] rounded-lg bg-paper" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setSelfPwdModalOpen(false)} className="px-4 py-2 text-xs border border-slate-300 dark:border-[#324942] rounded-lg cursor-pointer">إلغاء</button>
                <button type="submit" disabled={busy} className="px-5 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer">حفظ كلمة المرور</button>
              </div>
            </form>
          </div>
        )}

        {/* Modal: Create PostgreSQL User */}
        {createUserModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (newUserForm.password.length < 8) {
                  notify('error', 'يجب ألا تقل كلمة المرور عن 8 أحرف.');
                  return;
                }
                setBusy(true);
                try {
                  await savePostgresUserAccount({
                    displayName: newUserForm.displayName.trim(),
                    email: newUserForm.email.trim(),
                    phone: newUserForm.phone.trim() || undefined,
                    branch: newUserForm.branch.trim() || 'الوكالة',
                    branchId: activeBranchId || 'branch_main',
                    orgId: activeOrgId,
                    allowedOrgIds: [activeOrgId],
                    role: newUserForm.role,
                    status: newUserForm.status,
                    password: newUserForm.password,
                  });
                  notify('success', `تم إنشاء حساب المستخدم ${newUserForm.displayName} بنجاح.`);
                  setCreateUserModalOpen(false);
                  setNewUserForm({
                    displayName: '',
                    email: '',
                    phone: '',
                    branch: 'الوكالة',
                    role: 'ACCOUNTANT',
                    status: 'active',
                    password: '',
                  });
                } catch (err) {
                  notify('error', err instanceof Error ? err.message : 'تعذر إنشاء المستخدم');
                } finally {
                  setBusy(false);
                }
              }}
              className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl w-full max-w-md p-5 space-y-4 shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
                <h3 className="font-bold text-slate-900 dark:text-[#e6ede9]">إنشاء مستخدم جديد (PostgreSQL)</h3>
                <button type="button" onClick={() => setCreateUserModalOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-5 h-5" /></button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="sm:col-span-2">
                  <label className="block font-semibold mb-1">الاسم الكامل</label>
                  <input required value={newUserForm.displayName} onChange={(e) => setNewUserForm({ ...newUserForm, displayName: e.target.value })} className="w-full px-3 py-2 border border-slate-300 dark:border-[#324942] rounded-lg bg-paper" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">البريد الإلكتروني</label>
                  <input type="email" required value={newUserForm.email} onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })} className="w-full px-3 py-2 border border-slate-300 dark:border-[#324942] rounded-lg bg-paper font-mono" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">رقم الهاتف</label>
                  <input value={newUserForm.phone} onChange={(e) => setNewUserForm({ ...newUserForm, phone: e.target.value })} className="w-full px-3 py-2 border border-slate-300 dark:border-[#324942] rounded-lg bg-paper font-mono" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">الدور الوظيفي</label>
                  <SearchableSelect
                    value={newUserForm.role}
                    onChange={(val) => setNewUserForm({ ...newUserForm, role: val as UserRole })}
                    options={ALL_ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">الفرع</label>
                  <input value={newUserForm.branch} onChange={(e) => setNewUserForm({ ...newUserForm, branch: e.target.value })} className="w-full px-3 py-2 border border-slate-300 dark:border-[#324942] rounded-lg bg-paper" />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold mb-1">كلمة المرور الأولية (8 أحرف على الأقل)</label>
                  <input type="password" required minLength={8} value={newUserForm.password} onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })} className="w-full px-3 py-2 border border-slate-300 dark:border-[#324942] rounded-lg bg-paper" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setCreateUserModalOpen(false)} className="px-4 py-2 text-xs border border-slate-300 dark:border-[#324942] rounded-lg cursor-pointer">إلغاء</button>
                <button type="submit" disabled={busy} className="px-5 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer">إنشاء الحساب</button>
              </div>
            </form>
          </div>
        )}

        {/* Modal: Admin Reset Password for User */}
        {resetTargetUser && (
          <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (resetNewPwd.length < 8) {
                  notify('error', 'يجب ألا تقل كلمة المرور الجديدة عن 8 أحرف.');
                  return;
                }
                if (resetNewPwd !== resetConfirmPwd) {
                  notify('error', 'كلمتا المرور غير متطابقتين.');
                  return;
                }
                setBusy(true);
                try {
                  await resetPostgresUserPassword(resetTargetUser.uid, resetNewPwd);
                  notify('success', `تمت إعادة تعيين كلمة مرور المستخدم "${resetTargetUser.displayName}" بنجاح.`);
                  setResetTargetUser(null);
                } catch (err) {
                  notify('error', err instanceof Error ? err.message : 'تعذر إعادة تعيين كلمة المرور');
                } finally {
                  setBusy(false);
                }
              }}
              className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl w-full max-w-md p-5 space-y-4 shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
                <h3 className="font-bold text-slate-900 dark:text-[#e6ede9]">
                  إعادة تعيين كلمة المرور: {resetTargetUser.displayName}
                </h3>
                <button type="button" onClick={() => setResetTargetUser(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-5 h-5" /></button>
              </div>
              <div className="space-y-3 text-xs">
                <div className="text-slate-600 dark:text-[#a8bcb4]">
                  البريد: <span className="font-mono">{resetTargetUser.email || resetTargetUser.uid}</span>
                </div>
                <div>
                  <label className="block font-semibold mb-1">كلمة المرور الجديدة (8 أحرف على الأقل)</label>
                  <input type="password" required minLength={8} value={resetNewPwd} onChange={(e) => setResetNewPwd(e.target.value)} className="w-full px-3 py-2 border border-slate-300 dark:border-[#324942] rounded-lg bg-paper" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">تأكيد كلمة المرور الجديدة</label>
                  <input type="password" required minLength={8} value={resetConfirmPwd} onChange={(e) => setResetConfirmPwd(e.target.value)} className="w-full px-3 py-2 border border-slate-300 dark:border-[#324942] rounded-lg bg-paper" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setResetTargetUser(null)} className="px-4 py-2 text-xs border border-slate-300 dark:border-[#324942] rounded-lg cursor-pointer">إلغاء</button>
                <button type="submit" disabled={busy} className="px-5 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer">تأكيد إعادة التعيين</button>
              </div>
            </form>
          </div>
        )}
        {/* Modal: Edit User Scope, Limits & Custom Commercial Permissions */}
        {editingAccessUser && (
          <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                try {
                  const maxDisc =
                    accessMaxDiscount.trim() === ''
                      ? null
                      : Math.max(0, Math.min(100, Number(accessMaxDiscount)));
                  const maxAppr =
                    accessMaxApproval.trim() === '' ? null : Math.max(0, Number(accessMaxApproval));
                  await updateUserRoleOrStatus(editingAccessUser.uid, {
                    allowedBranchIds: accessBranchIds,
                    allowedWarehouseIds: accessWarehouseIds,
                    maxDiscountPercent: Number.isFinite(maxDisc as number) ? maxDisc : null,
                    maxApprovalAmount: Number.isFinite(maxAppr as number) ? maxAppr : null,
                    customPermissions: accessCustomPerms,
                  });
                  notify('success', `تم تحديث نطاق العمل والحدود والصلاحيات التفصيلية لـ ${editingAccessUser.displayName}`);
                  setEditingAccessUser(null);
                } catch (err) {
                  notify('error', err instanceof Error ? err.message : 'تعذر حفظ نطاق وصلاحيات المستخدم');
                } finally {
                  setBusy(false);
                }
              }}
              className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl w-full max-w-2xl p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
                <div>
                  <h3 className="font-bold text-slate-900 dark:text-[#e6ede9]">
                    نطاق الفروع والمستودعات والصلاحيات التفصيلية: {editingAccessUser.displayName}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-[#8fa59d] mt-0.5">
                    الدور الأساسي: {ROLE_LABELS[editingAccessUser.role]} · اترك الفروع أو المستودعات فارغة للسماح بالكل
                  </p>
                </div>
                <button type="button" onClick={() => setEditingAccessUser(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer"><X className="w-5 h-5" /></button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-semibold mb-1">أقصى نسبة خصم تجاري مسموحة (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    placeholder="افتراضي الدور"
                    value={accessMaxDiscount}
                    onChange={(e) => setAccessMaxDiscount(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-[#324942] rounded-lg bg-paper tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">سقف الاعتماد المالي للمستند</label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="غير مقيد"
                    value={accessMaxApproval}
                    onChange={(e) => setAccessMaxApproval(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-[#324942] rounded-lg bg-paper tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="space-y-1.5">
                  <div className="font-bold text-slate-800 dark:text-[#e6ede9]">الفروع المسموحة</div>
                  <div className="border border-slate-200 dark:border-[#263934] rounded-lg p-2.5 space-y-1.5 max-h-36 overflow-y-auto">
                    {branches.map((b) => (
                      <label key={b.id} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={accessBranchIds.includes(b.id)}
                          onChange={(e) =>
                            setAccessBranchIds((prev) =>
                              e.target.checked ? [...prev, b.id] : prev.filter((id) => id !== b.id)
                            )
                          }
                          className="rounded text-teal-700"
                        />
                        <span>{b.name}</span>
                      </label>
                    ))}
                    {branches.length === 0 && <span className="text-slate-400">لا توجد فروع مسجلة</span>}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="font-bold text-slate-800 dark:text-[#e6ede9]">المستودعات المسموحة</div>
                  <div className="border border-slate-200 dark:border-[#263934] rounded-lg p-2.5 space-y-1.5 max-h-36 overflow-y-auto">
                    {warehouses.map((w) => (
                      <label key={w.id} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={accessWarehouseIds.includes(w.id)}
                          onChange={(e) =>
                            setAccessWarehouseIds((prev) =>
                              e.target.checked ? [...prev, w.id] : prev.filter((id) => id !== w.id)
                            )
                          }
                          className="rounded text-teal-700"
                        />
                        <span>{w.name}</span>
                      </label>
                    ))}
                    {warehouses.length === 0 && <span className="text-slate-400">لا توجد مستودعات مسجلة</span>}
                  </div>
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-slate-800 dark:text-[#e6ede9]">
                    صلاحيات تفصيلية إضافية مخصصة ({accessCustomPerms.length})
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {(['general', 'consignment', 'commercial'] as PermissionCategory[]).map((cat) => {
                      const catTotal = ALL_DOMAIN_PERMISSIONS.filter((p) => p.category === cat).length;
                      const catSelected = ALL_DOMAIN_PERMISSIONS.filter(
                        (p) => p.category === cat && accessCustomPerms.includes(p.key)
                      ).length;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setAccessPermCategory(cat)}
                          className={`px-2.5 py-1 text-[11px] font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                            accessPermCategory === cat
                              ? 'bg-teal-700 text-white'
                              : 'bg-slate-100 dark:bg-[#192723] text-slate-700 dark:text-[#c7d5cf] hover:bg-slate-200 dark:hover:bg-[#20332d]'
                          }`}
                        >
                          {PERMISSION_CATEGORY_LABELS[cat]} ({catSelected}/{catTotal})
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 border border-slate-200 dark:border-[#263934] rounded-lg p-3 max-h-52 overflow-y-auto">
                  {ALL_DOMAIN_PERMISSIONS.filter((p) => p.category === accessPermCategory).map((perm) => {
                    const roleDefault = (ROLE_DOMAIN_PERMISSIONS[editingAccessUser.role] || []).includes(perm.key);
                    return (
                      <label key={perm.key} className="flex items-center gap-2 cursor-pointer py-0.5">
                        <input
                          type="checkbox"
                          checked={accessCustomPerms.includes(perm.key)}
                          onChange={(e) =>
                            setAccessCustomPerms((prev) =>
                              e.target.checked ? [...prev, perm.key] : prev.filter((k) => k !== perm.key)
                            )
                          }
                          className="rounded text-teal-700"
                        />
                        <span className="truncate">
                          <span className="text-[10px] text-slate-500 ml-1">[{perm.group}]</span>
                          {perm.label}
                          {roleDefault && (
                            <span className="text-[10px] text-emerald-600 dark:text-emerald-400 mr-1">(من الدور)</span>
                          )}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-[#263934]">
                <button type="button" onClick={() => setEditingAccessUser(null)} className="px-4 py-2 text-xs border border-slate-300 dark:border-[#324942] rounded-lg cursor-pointer">إلغاء</button>
                <button type="submit" disabled={busy} className="px-5 py-2 text-xs font-semibold bg-teal-700 text-white rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer">حفظ النطاق والصلاحيات</button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // BACKUP & RESTORE + DEMO DATA
  return (
    <div className="space-y-4">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Sprout className="w-6 h-6 text-teal-700 dark:text-emerald-400" />
            <div>
              <h2 className="font-bold text-slate-900 dark:text-[#e6ede9]">البيانات التجريبية الافتراضية للوكالة</h2>
              <p className="text-xs text-slate-500 dark:text-[#8fa59d] mt-0.5">
                مجموعة بيانات متكاملة تشمل دليل الحسابات، المزارعين، العملاء، الدلالين، استلام الأمانات، الفواتير، السندات، القروض، والقيود المحاسبية
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              disabled={busy || !can('create')}
              onClick={async () => {
                setBusy(true);
                try {
                  await loadDemoData(false);
                } finally {
                  setBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 text-white text-xs font-medium rounded-lg hover:bg-teal-800 disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              تحميل البيانات التجريبية الناقصة
            </button>
            <button
              disabled={busy || !can('restore')}
              onClick={async () => {
                setBusy(true);
                try {
                  await loadDemoData(true);
                } finally {
                  setBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 border border-slate-300 dark:border-[#324942] bg-paper text-slate-800 dark:text-[#dce5e0] text-xs font-medium rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] disabled:opacity-50"
            >
              <ArchiveRestore className="w-3.5 h-3.5" />
              استعادة المحذوفة من البيانات التجريبية
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 text-xs tabular-nums">
          <div className="p-2.5 bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg">
            <div className="text-slate-500 dark:text-[#8fa59d]">العملات والأصناف</div>
            <div className="font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">{currencies.length} عملات · {produceItems.length} أصناف</div>
          </div>
          <div className="p-2.5 bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg">
            <div className="text-slate-500 dark:text-[#8fa59d]">دليل الحسابات</div>
            <div className="font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">{chartAccounts.length} حساباً</div>
          </div>
          <div className="p-2.5 bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg">
            <div className="text-slate-500 dark:text-[#8fa59d]">الأطراف</div>
            <div className="font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">{farmers.length} مزارعين · {customers.length} عملاء · {brokers.length} دلالين</div>
          </div>
          <div className="p-2.5 bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg">
            <div className="text-slate-500 dark:text-[#8fa59d]">استلام الأمانات</div>
            <div className="font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">{consignments.length} سندات</div>
          </div>
          <div className="p-2.5 bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg">
            <div className="text-slate-500 dark:text-[#8fa59d]">الفواتير والسندات</div>
            <div className="font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">{invoices.length} فواتير · {vouchers.length} سندات</div>
          </div>
          <div className="p-2.5 bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg">
            <div className="text-slate-500 dark:text-[#8fa59d]">القروض والقيود</div>
            <div className="font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">{loans.length} قروض · {journalEntries.length} قيود</div>
          </div>
        </div>
      </div>

      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-3">
          <DatabaseBackup className="w-6 h-6 text-teal-700 dark:text-emerald-400" />
          <div>
            <h2 className="font-bold text-slate-900 dark:text-[#e6ede9]">النسخ الاحتياطي والاستعادة الآمنة (JSON)</h2>
            <p className="text-xs text-slate-500 dark:text-[#8fa59d] mt-0.5">
              يتم تصدير جميع الجداول والسجلات بصيغة JSON، وعند الاستعادة يقوم النظام تلقائياً بتنزيل نسخة أمان مسبقة قبل الكتابة
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          <div className="border border-slate-200 dark:border-[#263934] rounded-xl p-5 space-y-3 bg-slate-50 dark:bg-[#192723]">
            <h3 className="font-bold text-slate-900 dark:text-[#e6ede9] text-sm">تصدير نسخة احتياطية كاملة</h3>
            <p className="text-xs text-slate-600 dark:text-[#a8bcb4]">تتضمن العملات، الأصناف، الدليل المحاسبي، الأطراف، الفواتير، السندات، القروض، التسويات، والقيود.</p>
            <button
              disabled={busy || !can('export')}
              onClick={async () => {
                setBusy(true);
                try {
                  if (!isCloudConnected) {
                    const localPayload = {
                      app: 'FARMER TRUST ERP',
                      version: '2.0',
                      orgId: activeOrgId,
                      branchId: activeBranchId,
                      exportedAt: new Date().toISOString(),
                      offlineSnapshot: true,
                      collections: {
                        companies,
                        branches,
                        currencies,
                        measure_units: measureUnits,
                        produce_items: produceItems,
                        supplier_groups: supplierGroups,
                        customer_groups: customerGroups,
                        account_groups: accountGroups,
                        chart_accounts: chartAccounts,
                        cashboxes,
                        farmers,
                        customers,
                        brokers,
                        consignments,
                        inventory_movements: inventoryMovements,
                        invoices,
                        loans,
                        settlements,
                        vouchers,
                        cashbox_closures: cashboxClosures,
                        journal_entries: journalEntries,
                        warehouses,
                        warehouse_locations: warehouseLocations,
                        product_unit_conversions: productUnitConversions,
                        inventory_cost_layers: inventoryCostLayers,
                        stock_reservations: stockReservations,
                        stock_transfers: stockTransfers,
                        stock_counts: stockCounts,
                        inventory_adjustments: inventoryAdjustments,
                        ownership_conversions: ownershipConversions,
                        purchase_requests: purchaseRequests,
                        purchase_orders: purchaseOrders,
                        goods_receipts: goodsReceipts,
                        purchase_invoices: purchaseInvoices,
                        purchase_returns: purchaseReturns,
                        supplier_notes: supplierNotes,
                        sales_quotations: salesQuotations,
                        sales_orders: salesOrders,
                        sales_deliveries: salesDeliveries,
                        commercial_sales_invoices: commercialSalesInvoices,
                        sales_returns: salesReturns,
                        document_sequences: documentSequences,
                      },
                    };
                    downloadFile(
                      JSON.stringify(localPayload, null, 2),
                      `farmer-trust-offline-backup-${new Date().toISOString().slice(0, 10)}.json`
                    );
                    notify('success', 'تم تصدير نسخة احتياطية محلية من البيانات المتاحة دون اتصال');
                    return;
                  }
                  const json = await exportFullBackupJson();
                  downloadFile(json, `farmer-trust-backup-${new Date().toISOString().slice(0, 10)}.json`);
                  notify('success', 'تم تصدير النسخة الاحتياطية بنجاح');
                } catch (err) {
                  notify('error', err instanceof Error ? err.message : 'تعذر التصدير');
                } finally {
                  setBusy(false);
                }
              }}
              className="inline-flex items-center gap-2 px-4 py-2 bg-teal-700 text-white text-sm font-medium rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              تنزيل النسخة الاحتياطية
            </button>
          </div>

          <div className="border border-slate-200 dark:border-[#263934] rounded-xl p-5 space-y-3 bg-slate-50 dark:bg-[#192723]">
            <h3 className="font-bold text-slate-900 dark:text-[#e6ede9] text-sm">استعادة من ملف نسخة احتياطية</h3>
            <p className="text-xs text-slate-600 dark:text-[#a8bcb4]">يتم التحقق من صحة الملف أولاً ثم أخذ نسخة احتياطية وقائية تلقائياً قبل استيراد السجلات.</p>
            <label className={`inline-flex items-center gap-2 px-4 py-2 border border-slate-300 dark:border-[#324942] bg-paper text-slate-800 dark:text-[#dce5e0] text-sm font-medium rounded-lg hover:bg-slate-100 dark:hover:bg-[#1f302b] cursor-pointer ${!can('manage') || !isCloudConnected ? 'opacity-50 pointer-events-none' : ''}`}>
              <Upload className="w-4 h-4" />
              اختيار ملف JSON للاستعادة
              <input
                type="file"
                accept=".json,application/json"
                className="hidden"
                disabled={!can('manage') || !isCloudConnected}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (!isCloudConnected) {
                    notify('warning', 'استعادة النسخة الاحتياطية إلى السحابة تتطلب الاتصال بالإنترنت وتسجيل الدخول');
                    e.target.value = '';
                    return;
                  }
                  setBusy(true);
                  try {
                    const text = await file.text();
                    const res = await restoreFullBackupJson(text);
                    downloadFile(res.preRestoreBackup, `pre-restore-safety-${Date.now()}.json`);
                    notify('success', `تمت استعادة ${res.restoredCount} سجل وتنزيل نسخة الأمان الوقائية`);
                  } catch (err) {
                    notify('error', err instanceof Error ? err.message : 'فشل التحقق أو الاستعادة');
                  } finally {
                    setBusy(false);
                    e.target.value = '';
                  }
                }}
              />
            </label>
          </div>
        </div>
      </div>

      {/* Req #25: Automated & Scheduled Database Backup */}
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <CalendarClock className="w-6 h-6 text-teal-700 dark:text-emerald-400" />
            <div>
              <h2 className="font-bold text-slate-900 dark:text-[#e6ede9]">النسخ الاحتياطي الآلي والمجدول لقاعدة البيانات</h2>
              <p className="text-xs text-slate-500 dark:text-[#8fa59d] mt-0.5">
                أخذ نسخ احتياطية دورية تلقائياً حسب الجدول المحدد مع التشفير والاحتفاظ التلقائي بأحدث النسخ (PostgreSQL / IndexedDB)
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || backupsLoading}
              onClick={() => void refreshScheduledBackups()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-[#324942] text-xs font-medium rounded-lg hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${backupsLoading ? 'animate-spin' : ''}`} />
              تحديث السجل
            </button>
            <button
              type="button"
              disabled={busy || !can('export')}
              onClick={async () => {
                setBusy(true);
                try {
                  const res = await runScheduledBackupNow({
                    orgId: activeOrgId,
                    triggerType: 'manual',
                    schedule: scheduleForm,
                    createdBy: userProfile?.uid,
                    isOffline: isOfflineSession || !isOnline,
                  });
                  setScheduleForm(res.updatedSchedule);
                  await refreshScheduledBackups();
                  notify('success', `تم إنشاء نسخة احتياطية مجدولة فورية (${res.record.recordCount} سجل).`);
                } catch (err) {
                  notify('error', err instanceof Error ? err.message : 'تعذر تنفيذ النسخ الاحتياطي الفوري');
                } finally {
                  setBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-teal-700 text-white text-xs font-semibold rounded-lg hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              تشغيل الآن
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 p-4 rounded-xl border border-slate-200 dark:border-[#263934] bg-slate-50 dark:bg-[#192723] text-xs items-end">
          <label className="flex items-center gap-2 font-semibold text-slate-800 dark:text-[#e6ede9] cursor-pointer h-[34px]">
            <input
              type="checkbox"
              checked={scheduleForm.enabled}
              onChange={(e) => setScheduleForm({ ...scheduleForm, enabled: e.target.checked })}
              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            تفعيل الجدولة الآلية
          </label>

          <div>
            <label className="block font-semibold mb-1">وتيرة التكرار</label>
            <SearchableSelect
              variant="compact"
              value={scheduleForm.frequency}
              onChange={(val) =>
                setScheduleForm({ ...scheduleForm, frequency: val as ScheduledBackupFrequency })
              }
              options={[
                { value: 'hourly', label: 'كل عدد ساعات محدد' },
                { value: 'daily', label: 'يومياً في وقت محدد' },
                { value: 'weekly', label: 'أسبوعياً في وقت محدد' },
              ]}
            />
          </div>

          {scheduleForm.frequency === 'hourly' ? (
            <div>
              <label className="block font-semibold mb-1">كل (ساعة)</label>
              <input
                type="number"
                min={1}
                max={168}
                value={scheduleForm.intervalHours}
                onChange={(e) =>
                  setScheduleForm({
                    ...scheduleForm,
                    intervalHours: Math.max(1, Math.min(168, Number(e.target.value) || 1)),
                  })
                }
                className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-[#324942] rounded-lg bg-paper tabular-nums"
              />
            </div>
          ) : (
            <div>
              <label className="block font-semibold mb-1">وقت التنفيذ</label>
              <input
                type="time"
                value={scheduleForm.timeOfDay}
                onChange={(e) => setScheduleForm({ ...scheduleForm, timeOfDay: e.target.value || '23:00' })}
                className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-[#324942] rounded-lg bg-paper tabular-nums"
              />
            </div>
          )}

          <div>
            <label className="block font-semibold mb-1">عدد النسخ المحتفظ بها</label>
            <input
              type="number"
              min={1}
              max={100}
              value={scheduleForm.retentionCount}
              onChange={(e) =>
                setScheduleForm({
                  ...scheduleForm,
                  retentionCount: Math.max(1, Math.min(100, Number(e.target.value) || 7)),
                })
              }
              className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-[#324942] rounded-lg bg-paper tabular-nums"
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-[#c7d5cf] cursor-pointer">
              <input
                type="checkbox"
                checked={scheduleForm.encrypt}
                onChange={(e) => setScheduleForm({ ...scheduleForm, encrypt: e.target.checked })}
                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              تشفير النسخة
            </label>
            <button
              type="button"
              disabled={busy || !can('manage') || !isCloudConnected}
              onClick={async () => {
                setBusy(true);
                try {
                  const normalized = normalizeBackupSchedule(scheduleForm);
                  const nextRunAt = normalized.enabled
                    ? computeNextBackupRunAt(normalized, new Date()) || undefined
                    : undefined;
                  const saved = await updateBackupScheduleConfig(activeOrgId, {
                    ...normalized,
                    nextRunAt,
                  });
                  setScheduleForm(saved);
                  notify('success', 'تم حفظ إعدادات الجدولة الآلية للنسخ الاحتياطي.');
                } catch (err) {
                  notify('error', err instanceof Error ? err.message : 'تعذر حفظ إعدادات الجدولة');
                } finally {
                  setBusy(false);
                }
              }}
              className="px-3.5 py-1.5 bg-slate-900 dark:bg-teal-700 text-white rounded-lg font-semibold hover:bg-slate-800 dark:hover:bg-teal-600 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              حفظ الجدول
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-[#a8bcb4] tabular-nums">
          <span>
            آخر نسخة آلية:{' '}
            <strong className="text-slate-900 dark:text-[#e6ede9]">
              {scheduleForm.lastRunAt ? formatDateTimeSlash(scheduleForm.lastRunAt) : 'لم يتم التنفيذ بعد'}
            </strong>
          </span>
          <span>
            الموعد القادم المجدول:{' '}
            <strong className="text-teal-700 dark:text-emerald-400">
              {scheduleForm.enabled && scheduleForm.nextRunAt
                ? formatDateTimeSlash(scheduleForm.nextRunAt)
                : 'متوقف'}
            </strong>
          </span>
        </div>

        {confirmRestoreId && (
          <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-amber-900 dark:text-amber-200">
              تأكيد استعادة النسخة الاحتياطية المحددة؟ سيتم استبدال السجلات بالنسخة المحددة.
            </span>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setConfirmRestoreId(null)} className="px-3 py-1 border border-slate-300 dark:border-[#324942] rounded-md cursor-pointer">إلغاء</button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const target = confirmRestoreId;
                  setConfirmRestoreId(null);
                  setBusy(true);
                  try {
                    const res = await restoreScheduledBackup(target, activeOrgId);
                    notify('success', `تمت استعادة ${res.restoredCount} سجل من النسخة الاحتياطية بنجاح.`);
                  } catch (err) {
                    notify('error', err instanceof Error ? err.message : 'تعذر استعادة النسخة الاحتياطية');
                  } finally {
                    setBusy(false);
                  }
                }}
                className="px-3 py-1 bg-amber-700 text-white font-semibold rounded-md hover:bg-amber-800 cursor-pointer"
              >
                نعم، استعادة الآن
              </button>
            </div>
          </div>
        )}

        {confirmDeleteId && (
          <div className="p-3 rounded-lg border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/40 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-rose-900 dark:text-rose-200">
              تأكيد حذف النسخة الاحتياطية المحددة من السجل نهائياً؟
            </span>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setConfirmDeleteId(null)} className="px-3 py-1 border border-slate-300 dark:border-[#324942] rounded-md cursor-pointer">إلغاء</button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const target = confirmDeleteId;
                  setConfirmDeleteId(null);
                  setBusy(true);
                  try {
                    await deleteScheduledBackup(target, activeOrgId);
                    await refreshScheduledBackups();
                    notify('success', 'تم حذف النسخة الاحتياطية من السجل.');
                  } catch (err) {
                    notify('error', err instanceof Error ? err.message : 'تعذر حذف النسخة الاحتياطية');
                  } finally {
                    setBusy(false);
                  }
                }}
                className="px-3 py-1 bg-rose-700 text-white font-semibold rounded-md hover:bg-rose-800 cursor-pointer"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        )}

        <div className="overflow-x-auto border border-slate-200 dark:border-[#263934] rounded-lg">
          <table className="w-full text-xs tabular-nums">
            <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
              <tr>
                <th className="px-3 py-2 text-right">تاريخ الإنشاء</th>
                <th className="px-3 py-2 text-right">نوع التشغيل</th>
                <th className="px-3 py-2 text-center">الحالة</th>
                <th className="px-3 py-2 text-left">السجلات</th>
                <th className="px-3 py-2 text-left">الحجم (KB)</th>
                <th className="px-3 py-2 text-center">التشفير</th>
                <th className="px-3 py-2 text-center">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
              {scheduledBackups.map((bk) => (
                <tr key={bk.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                  <td className="px-3 py-2 font-mono">{formatDateTimeSlash(bk.createdAt)}</td>
                  <td className="px-3 py-2">
                    {bk.triggerType === 'scheduled' ? 'تلقائي مجدول' : 'يدوي فوري'}
                  </td>
                  <td className="px-3 py-2 text-center font-semibold text-emerald-700 dark:text-emerald-400">
                    {bk.status === 'failed' ? 'فشل' : 'مكتمل'}
                  </td>
                  <td className="px-3 py-2 text-left">{formatNum(bk.recordCount)}</td>
                  <td className="px-3 py-2 text-left">{formatNum(Math.max(1, Math.round(bk.byteSize / 1024)))}</td>
                  <td className="px-3 py-2 text-center">{bk.encrypted ? 'مشفرة' : 'نصية JSON'}</td>
                  <td className="px-3 py-2 text-center">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const file = await downloadScheduledBackup(bk.id, activeOrgId);
                            downloadFile(file.content, file.filename);
                            notify('success', 'تم تنزيل ملف النسخة الاحتياطية.');
                          } catch (err) {
                            notify('error', err instanceof Error ? err.message : 'تعذر التنزيل');
                          }
                        }}
                        className="text-teal-700 dark:text-emerald-400 hover:underline font-semibold cursor-pointer"
                      >
                        تنزيل
                      </button>
                      {can('manage') && (
                        <>
                          <button
                            type="button"
                            onClick={() => setConfirmRestoreId(bk.id)}
                            className="text-amber-700 dark:text-amber-400 hover:underline font-semibold cursor-pointer"
                          >
                            استعادة
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(bk.id)}
                            className="text-rose-600 dark:text-rose-400 hover:underline font-semibold cursor-pointer"
                          >
                            حذف
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {scheduledBackups.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-slate-400 dark:text-[#738a82]">
                    {backupsLoading ? 'جاري تحميل سجل النسخ الاحتياطي...' : 'لا توجد نسخ احتياطية آلية محفوظة بعد.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
