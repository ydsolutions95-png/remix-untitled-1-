import React, { useState } from 'react';
import {
  Activity,
  ArchiveRestore,
  ArrowLeftRight,
  ArrowRight,
  BarChart3,
  BookOpen,
  Boxes,
  Building2,
  Calculator,
  ClipboardList,
  Coins,
  DatabaseBackup,
  FileCheck2,
  FileSpreadsheet,
  FolderTree,
  GitBranch,
  HandCoins,
  Keyboard,
  Layers,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  Package,
  Plus,
  Receipt,
  RefreshCw,
  Scale,
  Settings,
  Shield,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Sprout,
  Tag,
  Trash2,
  Users,
  Wallet,
  Warehouse,
  WifiOff,
  X,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { AppTab, OfflineDraftItem } from '../types/accounting';
import { canAccessTab, ROLE_LABELS } from '../utils/rbac';
import { dispatchShortcutAction } from '../utils/shortcuts';
import { OfflineBanner } from './OfflineBanner';
import { PWAInstallButton } from './PWAInstallButton';
import { SearchableSelect } from './SearchableSelect';
import { ThemeSwitcher } from './ThemeSwitcher';

interface NavGroup {
  title: string;
  items: { id: AppTab; label: string; icon: React.ComponentType<{ className?: string }>; shortcut?: string }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'العمليات التشغيلية',
    items: [
      { id: 'dashboard', label: 'لوحة التحكم', icon: Activity },
      { id: 'consignments', label: 'استلام الأمانات', icon: Package },
      { id: 'inventory', label: 'إدارة المخزون', icon: Boxes },
      { id: 'invoices', label: 'فواتير الموردين', icon: FileSpreadsheet, shortcut: 'Alt+1' },
    ],
  },
  {
    title: 'النشاط التجاري والمخازن',
    items: [
      { id: 'warehouses', label: 'المستودعات والمواقع', icon: Warehouse },
      { id: 'inventory-operations', label: 'العمليات المخزنية', icon: ArrowLeftRight },
      { id: 'commercial-purchases', label: 'المشتريات التجارية', icon: ShoppingCart },
      { id: 'commercial-sales', label: 'المبيعات التجارية', icon: ShoppingBag },
      { id: 'commercial-reports', label: 'التقارير التجارية', icon: BarChart3 },
    ],
  },
  {
    title: 'المالية والتسويات',
    items: [
      { id: 'loans', label: 'القروض والسلف', icon: HandCoins },
      { id: 'settlements', label: 'التسويات', icon: FileCheck2 },
      { id: 'vouchers', label: 'السندات والصندوق', icon: Wallet, shortcut: 'Alt+V' },
    ],
  },
  {
    title: 'المحاسبة والأستاذ',
    items: [
      { id: 'party-balances', label: 'أرصدة العملاء والموردين', icon: Users },
      { id: 'ledger', label: 'كشوف الحسابات', icon: BookOpen, shortcut: 'Alt+0' },
      { id: 'journal-entries', label: 'إدخال القيود', icon: Scale, shortcut: 'Alt+J' },
      { id: 'journal-report', label: 'تقرير القيود', icon: ClipboardList, shortcut: 'Alt+K' },
      { id: 'chart-of-accounts', label: 'دليل الحسابات', icon: GitBranch, shortcut: 'Alt+9' },
    ],
  },
  {
    title: 'الأطراف والتصنيفات',
    items: [
      { id: 'parties', label: 'دليل الأطراف', icon: Users, shortcut: 'Alt+2' },
      { id: 'items', label: 'الأصناف الزراعية', icon: Sprout, shortcut: 'Alt+3' },
      { id: 'units', label: 'وحدات القياس', icon: Tag, shortcut: 'Alt+4' },
      { id: 'currencies', label: 'العملات والصرف', icon: Coins, shortcut: 'Alt+5' },
      { id: 'supplier-groups', label: 'مجموعات الموردين', icon: Layers, shortcut: 'Alt+8' },
      { id: 'customer-groups', label: 'مجموعات العملاء', icon: Layers, shortcut: 'Alt+7' },
      { id: 'account-groups', label: 'مجموعات الحسابات', icon: FolderTree, shortcut: 'Alt+6' },
    ],
  },
  {
    title: 'التقارير والإدارة',
    items: [
      { id: 'reports', label: 'التقارير والتحليلات', icon: Receipt, shortcut: 'Alt+R' },
      { id: 'ai-assistant', label: 'المساعد المالي الذكي', icon: Sparkles },
      { id: 'settings', label: 'إعدادات النظام', icon: Settings },
      { id: 'invoice-expenses', label: 'مصروفات الفاتورة', icon: Calculator },
      { id: 'sync-management', label: 'إدارة المزامنة', icon: RefreshCw },
      { id: 'recycle-bin', label: 'سلة المحذوفات', icon: Trash2 },
      { id: 'users-rbac', label: 'المستخدمون والصلاحيات', icon: Shield },
      { id: 'backup', label: 'النسخ الاحتياطي', icon: DatabaseBackup },
    ],
  },
];

const TAB_TITLES: Record<AppTab, string> = {
  dashboard: 'لوحة التحكم الرئيسية',
  consignments: 'إدارة استلام الأمانات',
  inventory: 'إدارة المخزون والدفعات',
  warehouses: 'المستودعات والمواقع ووحدات الأصناف',
  'inventory-operations': 'العمليات المخزنية (تحويل، جرد، تسوية، تحويل ملكية)',
  'commercial-purchases': 'دورة المشتريات التجارية والموردين',
  'commercial-sales': 'دورة المبيعات التجارية ونقاط البيع',
  'commercial-reports': 'التقارير التجارية وتقييم المخزون ومطابقة الأستاذ',
  invoices: 'فواتير الموردين — فاتورة مبيعات مورد',
  loans: 'إدارة القروض النقدية والعينية',
  settlements: 'إدارة تسويات المزارعين',
  parties: 'دليل المزارعين والعملاء والدلالين',
  'party-balances': 'أرصدة العملاء والموردين',
  items: 'الأصناف الزراعية',
  units: 'وحدات القياس',
  currencies: 'العملات وأسعار الصرف التاريخية',
  'account-groups': 'مجموعات الحسابات',
  'customer-groups': 'مجموعات العملاء',
  'supplier-groups': 'مجموعات الموردين والمزارعين',
  'chart-of-accounts': 'دليل الحسابات الشجري',
  ledger: 'كشوف الحسابات والأستاذ المساعد',
  vouchers: 'السندات والصناديق والبنوك',
  'journal-entries': 'إدخال القيود المحاسبية',
  'journal-report': 'تقرير القيود اليومية',
  reports: 'مركز تقارير الوكالة',
  'ai-assistant': 'المساعد المحاسبي والتدقيقي الذكي',
  settings: 'إعدادات النظام وفواتير المبيعات',
  'invoice-expenses': 'إعدادات مصروفات الفاتورة',
  'sync-management': 'إدارة المزامنة والمخزن المحلي',
  'recycle-bin': 'سلة المحذوفات والاسترجاع',
  'users-rbac': 'المستخدمون والصلاحيات وسجل التدقيق',
  backup: 'النسخ الاحتياطي والاستعادة',
};

const DRAFT_TYPE_LABELS: Record<OfflineDraftItem['entityType'], string> = {
  invoice: 'فاتورة مبيعات',
  purchase_invoice: 'فاتورة مشتريات تجارية',
  commercial_sales_invoice: 'فاتورة مبيعات تجارية',
  consignment: 'سند استلام أمانة',
  voucher: 'سند قبض / صرف',
  journal: 'قيد محاسبي',
  loan: 'قرض / سلفة',
  inventory: 'حركة مخزنية',
  cashbox_closure: 'إقفال يومية صندوق',
  company_settings: 'إعدادات النظام',
  master: 'سجل أساسي / طرف',
};

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    activeTab,
    setActiveTab,
    canGoBack,
    backTargetLabel,
    goBack,
    userProfile,
    activeOrgId,
    activeBranchId,
    activeCompany,
    activeBranch,
    companies,
    permittedBranches,
    switchCompany,
    setActiveBranchId,
    isOnline,
    isOfflineSession,
    lastSyncedAt,
    offlineDrafts,
    isSyncingOffline,
    dismissOfflineDraft,
    syncOfflineDrafts,
    setShortcutsOpen,
    logout,
    signInWithGoogle,
    switchGoogleAccount,
    can,
  } = useErp();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [offlineModalOpen, setOfflineModalOpen] = useState(false);

  const handleNewInvoice = () => {
    setActiveTab('invoices');
    setTimeout(() => dispatchShortcutAction('nav:new-invoice'), 40);
  };

  const quickNavItems: { id: AppTab; label: string }[] = [
    { id: 'consignments', label: 'الأمانات' },
    { id: 'invoices', label: 'الفواتير' },
    { id: 'vouchers', label: 'السندات' },
    { id: 'ledger', label: 'كشوف الحساب' },
    { id: 'reports', label: 'التقارير' },
  ];

  return (
    <div className="min-h-screen flex bg-canvas text-slate-900 dark:text-[#e6ede9]" dir="rtl">
      {/* Desktop Sidebar — Deep Architectural Theme Surface */}
      <aside className="no-print hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-[var(--erp-sidebar-bg)] text-white border-l border-[var(--erp-sidebar-border)] h-screen sticky top-0">
        <div className="px-5 h-15 border-b border-[var(--erp-sidebar-border)] flex items-center gap-3 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-teal-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Sprout className="w-4 h-4" />
          </div>
          <span className="text-[15px] font-bold tracking-tight text-white whitespace-nowrap">
            FARMER TRUST ERP
          </span>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {NAV_GROUPS.map((group) => {
            const visibleItems = group.items.filter((item) =>
              canAccessTab(userProfile ?? undefined, item.id)
            );
            if (visibleItems.length === 0) return null;
            return (
              <div key={group.title} className="space-y-1">
                <div className="px-3 pb-0.5 text-[11px] font-semibold text-[#759a8f]">
                  {group.title}
                </div>
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveTab(item.id)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-xs rounded-lg transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[var(--erp-sidebar-active)] text-white font-semibold border border-emerald-400/25 shadow-xs'
                          : 'text-[#bdd3cd] font-medium border border-transparent hover:bg-[var(--erp-sidebar-hover)] hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-emerald-400' : 'text-[#759a8f]'}`} />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.shortcut && (
                        <span
                          className={`text-[10px] font-mono hidden xl:inline ${
                            active ? 'text-emerald-300/80' : 'text-[#5b7e74]'
                          }`}
                        >
                          {item.shortcut}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[var(--erp-sidebar-border)] space-y-2 bg-[var(--erp-sidebar-footer)]">
          {(companies.length > 0 || permittedBranches.length > 0) && (
            <div className="px-2.5 py-2 rounded-lg bg-[var(--erp-sidebar-card)] border border-[var(--erp-sidebar-border)] space-y-1.5 text-[11px]">
              {companies.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <SearchableSelect
                    ariaLabel="الشركة النشطة"
                    variant="sidebar"
                    value={activeOrgId}
                    onChange={(val) => switchCompany(val)}
                    options={companies.map((c) => ({ value: c.orgId, label: c.name }))}
                  />
                </div>
              )}
              {permittedBranches.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#90b5ab] shrink-0" />
                  <SearchableSelect
                    ariaLabel="الفرع النشط"
                    variant="sidebar"
                    value={activeBranchId || activeBranch?.id || ''}
                    onChange={(val) => setActiveBranchId(val)}
                    options={permittedBranches.map((b) => ({ value: b.id, label: b.name }))}
                  />
                </div>
              )}
            </div>
          )}
          <div className="px-2.5 py-2 rounded-lg bg-[var(--erp-sidebar-card)] border border-[var(--erp-sidebar-border)] text-xs space-y-0.5">
            <div className="font-semibold text-white truncate">{userProfile?.displayName}</div>
            <div className="text-[11px] text-[#90b5ab] truncate">
              {userProfile ? ROLE_LABELS[userProfile.role] : ''} · {activeBranch?.name || activeCompany?.name || userProfile?.branch || 'الوكالة'}
            </div>
          </div>
          <ThemeSwitcher variant="sidebar" align="top" />
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs text-[#cde0db] bg-[var(--erp-sidebar-card)] border border-[var(--erp-sidebar-border)] rounded-lg hover:bg-[var(--erp-sidebar-hover)] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
            >
              <Keyboard className="w-3.5 h-3.5" />
              الاختصارات
            </button>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs text-rose-200 bg-rose-950/40 border border-rose-500/25 rounded-lg hover:bg-rose-900/60 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              title="تسجيل الخروج"
            >
              <LogOut className="w-3.5 h-3.5" />
              خروج
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-[var(--erp-sidebar-bg)] text-white h-full flex flex-col z-10 border-l border-[var(--erp-sidebar-border)]">
            <div className="px-4 py-3.5 border-b border-[var(--erp-sidebar-border)] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-md bg-teal-600 text-white flex items-center justify-center">
                  <Sprout className="w-4 h-4" />
                </div>
                <span className="font-bold text-sm text-white">FARMER TRUST ERP</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-[#90b5ab] hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-4">
              {NAV_GROUPS.map((group) => {
                const visibleItems = group.items.filter((item) =>
                  canAccessTab(userProfile ?? undefined, item.id)
                );
                if (visibleItems.length === 0) return null;
                return (
                  <div key={group.title} className="space-y-1">
                    <div className="px-3 text-[11px] font-semibold text-[#759a8f]">{group.title}</div>
                    {visibleItems.map((item) => {
                      const Icon = item.icon;
                      const active = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setActiveTab(item.id);
                            setMobileMenuOpen(false);
                          }}
                          className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-xs rounded-lg cursor-pointer ${
                            active
                              ? 'bg-[var(--erp-sidebar-active)] text-white font-semibold border border-emerald-400/25'
                              : 'text-[#bdd3cd] font-medium hover:bg-[var(--erp-sidebar-hover)]'
                          }`}
                        >
                          <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-emerald-400' : 'text-[#759a8f]'}`} />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </nav>
            <div className="p-3 border-t border-[var(--erp-sidebar-border)] space-y-2 bg-[var(--erp-sidebar-footer)]">
              {(companies.length > 0 || permittedBranches.length > 0) && (
                <div className="px-2.5 py-2 rounded-lg bg-[var(--erp-sidebar-card)] border border-[var(--erp-sidebar-border)] space-y-1.5 text-[11px]">
                  {companies.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <SearchableSelect
                        ariaLabel="الشركة النشطة"
                        variant="sidebar"
                        value={activeOrgId}
                        onChange={(val) => switchCompany(val)}
                        options={companies.map((c) => ({ value: c.orgId, label: c.name }))}
                      />
                    </div>
                  )}
                  {permittedBranches.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#90b5ab] shrink-0" />
                      <SearchableSelect
                        ariaLabel="الفرع النشط"
                        variant="sidebar"
                        value={activeBranchId || activeBranch?.id || ''}
                        onChange={(val) => setActiveBranchId(val)}
                        options={permittedBranches.map((b) => ({ value: b.id, label: b.name }))}
                      />
                    </div>
                  )}
                </div>
              )}
              <ThemeSwitcher variant="sidebar" align="top" />
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs truncate">
                  <div className="font-semibold text-white truncate">{userProfile?.displayName}</div>
                  <div className="text-[11px] text-[#90b5ab] truncate">
                    {userProfile ? ROLE_LABELS[userProfile.role] : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={logout}
                  className="px-3 py-1.5 text-xs text-rose-200 bg-rose-950/50 border border-rose-500/25 rounded-lg"
                >
                  خروج
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Crisp 3-Zone Header Bar */}
        <header className="no-print sticky top-0 z-30 bg-[var(--erp-header-bg)] backdrop-blur-sm border-b border-slate-200 dark:border-[#263934] px-4 lg:px-7 h-15 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -mr-2 text-slate-600 dark:text-[#a8bcb4] hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-[#1b2b26] cursor-pointer"
              aria-label="القائمة"
            >
              <Menu className="w-5 h-5" />
            </button>
            {canGoBack && (
              <button
                type="button"
                onClick={goBack}
                title={backTargetLabel ? `رجوع إلى ${backTargetLabel} (Alt+Backspace)` : 'رجوع للنافذة السابقة (Alt+Backspace)'}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-teal-800 dark:text-emerald-300 bg-teal-50 dark:bg-emerald-950/50 border border-teal-200 dark:border-emerald-800/60 rounded-lg hover:bg-teal-100 dark:hover:bg-emerald-950/80 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                <span>{backTargetLabel ? `رجوع: ${backTargetLabel}` : 'رجوع'}</span>
              </button>
            )}
            <h1 className="text-sm sm:text-base font-bold text-slate-900 dark:text-[#e6ede9] truncate">
              {TAB_TITLES[activeTab]}
            </h1>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-600 dark:text-[#a8bcb4] shrink-0 h-full">
            {quickNavItems
              .filter((nav) => canAccessTab(userProfile ?? undefined, nav.id))
              .map((nav) => {
                const active = activeTab === nav.id;
                return (
                  <button
                    key={nav.id}
                    type="button"
                    onClick={() => setActiveTab(nav.id)}
                    className={`relative h-full inline-flex items-center transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active ? 'text-teal-700 dark:text-emerald-400 font-semibold' : 'hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <span>{nav.label}</span>
                    {active && (
                      <span className="absolute bottom-0 right-0 left-0 h-0.5 bg-teal-700 dark:bg-emerald-400 rounded-t-full" />
                    )}
                  </button>
                );
              })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeSwitcher compact />
            <PWAInstallButton />
            {(!isOnline || isOfflineSession || offlineDrafts.length > 0) && (
              <button
                type="button"
                onClick={() => setOfflineModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/50 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <WifiOff className="w-3.5 h-3.5" />
                <span>مسودات محلية ({offlineDrafts.length})</span>
              </button>
            )}
            {can('create') && (
              <button
                type="button"
                onClick={handleNewInvoice}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 shadow-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                فاتورة جديدة
              </button>
            )}
            {isOfflineSession ? (
              isOnline && (
                <button
                  type="button"
                  onClick={() => void signInWithGoogle()}
                  title="تسجيل الدخول بحساب Google للمزامنة السحابية"
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 dark:text-emerald-300 bg-teal-50 dark:bg-emerald-950/50 border border-teal-200 dark:border-emerald-800/60 rounded-lg hover:bg-teal-100 dark:hover:bg-emerald-950/80 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  دخول للمزامنة
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={switchGoogleAccount}
                title="تسجيل الدخول بحساب Google آخر"
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-[#d0ded8] bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#2a3f39] rounded-lg hover:bg-slate-100 dark:hover:bg-[#20332d] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                تبديل الحساب
              </button>
            )}
          </div>
        </header>

        {/* Main Workspace */}
        <main className="flex-1 p-4 sm:p-5 lg:p-7 max-w-[1600px] w-full mx-auto space-y-5">
          <OfflineBanner onOpenQueue={() => setOfflineModalOpen(true)} />
          {userProfile?.role === 'READ_ONLY' && (
            <div className="no-print bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/50 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
              <span>
                أنت مسجل الدخول حالياً بحساب قراءة فقط ({userProfile.email || userProfile.displayName}). للتعديل وإدارة النظام، تواصل مع مدير النظام لترقية صلاحيتك أو بدّل إلى حساب مخوّل.
              </span>
              <button
                type="button"
                onClick={switchGoogleAccount}
                className="px-3.5 py-1.5 bg-amber-700 text-white rounded-lg font-semibold hover:bg-amber-800 cursor-pointer whitespace-nowrap"
              >
                تبديل إلى حساب Google آخر
              </button>
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Offline Draft Queue Modal */}
      {offlineModalOpen && (
        <div className="no-print fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl max-w-lg w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#263934] pb-3">
              <div className="flex items-center gap-2">
                <ArchiveRestore className="w-4 h-4 text-amber-700 dark:text-amber-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-[#e6ede9]">المسودات المحفوظة محلياً</h3>
              </div>
              <button
                type="button"
                onClick={() => setOfflineModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg px-3 py-2.5">
              <div className="space-y-0.5">
                <div className={isOnline ? 'text-teal-700 dark:text-emerald-400 font-medium' : 'text-amber-700 dark:text-amber-300 font-medium'}>
                  {!isOnline
                    ? 'غير متصل — ستتم المزامنة تلقائياً عند عودة الشبكة'
                    : isOfflineSession
                      ? 'متصل بالإنترنت — سجّل الدخول عبر Google لرفع المسودات'
                      : 'متصل بالإنترنت — جاهز للمزامنة'}
                </div>
                {lastSyncedAt && (
                  <div className="text-[11px] text-slate-500 dark:text-[#8fa59d] font-mono">
                    آخر مزامنة محلية: {lastSyncedAt.slice(0, 16).replace('T', ' ')}
                  </div>
                )}
              </div>
              {isOnline && isOfflineSession && (
                <button
                  type="button"
                  onClick={() => void signInWithGoogle()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-teal-700 text-white rounded-md font-semibold hover:bg-teal-800 cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>دخول للمزامنة</span>
                </button>
              )}
              {isOnline && !isOfflineSession && offlineDrafts.length > 0 && (
                <button
                  type="button"
                  disabled={isSyncingOffline}
                  onClick={() => syncOfflineDrafts()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-teal-700 text-white rounded-md font-semibold hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingOffline ? 'animate-spin' : ''}`} />
                  <span>{isSyncingOffline ? 'جاري المزامنة...' : 'مزامنة الكل'}</span>
                </button>
              )}
            </div>
            {offlineDrafts.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-[#8fa59d] py-6 text-center">لا توجد مسودات معلقة حالياً.</p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {offlineDrafts.map((d) => (
                  <div key={d.idempotencyKey} className="p-3 border border-slate-200 dark:border-[#263934] rounded-lg text-xs space-y-1.5 bg-paper">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 dark:text-[#e6ede9] truncate">{d.title}</div>
                        <div className="text-[11px] text-slate-500 dark:text-[#8fa59d] flex flex-wrap items-center gap-2 mt-0.5">
                          <span>{DRAFT_TYPE_LABELS[d.entityType]}</span>
                          <span>·</span>
                          <span className="font-mono">{d.createdAt.slice(0, 16).replace('T', ' ')}</span>
                          <span>·</span>
                          <span
                            className={
                              d.syncStatus === 'failed'
                                ? 'text-rose-700 dark:text-rose-400 font-semibold'
                                : d.syncStatus === 'syncing'
                                  ? 'text-teal-700 dark:text-emerald-400 font-semibold'
                                  : 'text-amber-700 dark:text-amber-300 font-medium'
                            }
                          >
                            {d.syncStatus === 'failed'
                              ? 'تعذرت المزامنة'
                              : d.syncStatus === 'syncing'
                                ? 'جاري الإرسال...'
                                : 'بانتظار المزامنة'}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        {isOnline && !isOfflineSession && (
                          <button
                            type="button"
                            disabled={isSyncingOffline}
                            onClick={() => syncOfflineDrafts(d.idempotencyKey)}
                            className="text-teal-700 dark:text-emerald-400 hover:underline font-semibold cursor-pointer disabled:opacity-50"
                          >
                            مزامنة
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => dismissOfflineDraft(d.idempotencyKey)}
                          className="text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
                        >
                          حذف
                        </button>
                      </div>
                    </div>
                    {d.errorMessage && (
                      <div className="text-[11px] text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/50 rounded px-2 py-1">
                        {d.errorMessage}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
            <div className="pt-2 border-t border-slate-200 dark:border-[#263934] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setOfflineModalOpen(false);
                  setActiveTab('sync-management');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>فتح مركز إدارة المزامنة</span>
              </button>
              <button
                type="button"
                onClick={() => setOfflineModalOpen(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-[#a8bcb4] hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
