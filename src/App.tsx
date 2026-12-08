/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy } from 'react';
import { Sprout } from 'lucide-react';
import { AppShell } from './components/AppShell';
import { AuthScreen } from './components/AuthScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ShortcutsModal } from './components/ShortcutsModal';
import { ToastContainer } from './components/ToastContainer';
import { ErpProvider, useErp } from './context/ErpContext';
import { ThemeProvider } from './context/ThemeContext';
import { canAccessTab } from './utils/rbac';

const AccountsLedger = lazy(() => import('./components/AccountsLedger').then((m) => ({ default: m.AccountsLedger })));
const AdminWorkspace = lazy(() => import('./components/AdminWorkspace').then((m) => ({ default: m.AdminWorkspace })));
const AgencyReports = lazy(() => import('./components/AgencyReports').then((m) => ({ default: m.AgencyReports })));
const AiAssistantWorkspace = lazy(() => import('./components/AiAssistantWorkspace').then((m) => ({ default: m.AiAssistantWorkspace })));
const AccountGroupsScreen = lazy(() => import('./components/CatalogScreens').then((m) => ({ default: m.AccountGroupsScreen })));
const CurrenciesScreen = lazy(() => import('./components/CatalogScreens').then((m) => ({ default: m.CurrenciesScreen })));
const CustomerGroupsScreen = lazy(() => import('./components/CatalogScreens').then((m) => ({ default: m.CustomerGroupsScreen })));
const ItemsScreen = lazy(() => import('./components/CatalogScreens').then((m) => ({ default: m.ItemsScreen })));
const SupplierGroupsScreen = lazy(() => import('./components/CatalogScreens').then((m) => ({ default: m.SupplierGroupsScreen })));
const UnitsScreen = lazy(() => import('./components/CatalogScreens').then((m) => ({ default: m.UnitsScreen })));
const ChartOfAccountsTree = lazy(() => import('./components/ChartOfAccountsTree').then((m) => ({ default: m.ChartOfAccountsTree })));
const ConsignmentsWorkspace = lazy(() => import('./components/ConsignmentsWorkspace').then((m) => ({ default: m.ConsignmentsWorkspace })));
const DashboardWorkspace = lazy(() => import('./components/DashboardWorkspace').then((m) => ({ default: m.DashboardWorkspace })));
const InventoryWorkspace = lazy(() => import('./components/InventoryWorkspace').then((m) => ({ default: m.InventoryWorkspace })));
const InvoiceExpensesWorkspace = lazy(() => import('./components/InvoiceExpensesWorkspace').then((m) => ({ default: m.InvoiceExpensesWorkspace })));
const InvoiceWorkspace = lazy(() => import('./components/InvoiceWorkspace').then((m) => ({ default: m.InvoiceWorkspace })));
const JournalEntriesWorkspace = lazy(() => import('./components/JournalEntriesWorkspace').then((m) => ({ default: m.JournalEntriesWorkspace })));
const LoansWorkspace = lazy(() => import('./components/LoansWorkspace').then((m) => ({ default: m.LoansWorkspace })));
const PartiesDirectory = lazy(() => import('./components/PartiesDirectory').then((m) => ({ default: m.PartiesDirectory })));
const PartyBalancesWorkspace = lazy(() => import('./components/PartyBalancesWorkspace').then((m) => ({ default: m.PartyBalancesWorkspace })));
const SettlementsWorkspace = lazy(() => import('./components/SettlementsWorkspace').then((m) => ({ default: m.SettlementsWorkspace })));
const SyncManagementWorkspace = lazy(() => import('./components/SyncManagementWorkspace').then((m) => ({ default: m.SyncManagementWorkspace })));
const SystemSettingsWorkspace = lazy(() => import('./components/SystemSettingsWorkspace').then((m) => ({ default: m.SystemSettingsWorkspace })));
const VouchersAndCashbox = lazy(() => import('./components/VouchersAndCashbox').then((m) => ({ default: m.VouchersAndCashbox })));
const WarehousesWorkspace = lazy(() => import('./components/WarehousesWorkspace').then((m) => ({ default: m.WarehousesWorkspace })));
const InventoryOperationsWorkspace = lazy(() => import('./components/InventoryOperationsWorkspace').then((m) => ({ default: m.InventoryOperationsWorkspace })));
const PurchasingWorkspace = lazy(() => import('./components/PurchasingWorkspace').then((m) => ({ default: m.PurchasingWorkspace })));
const CommercialSalesWorkspace = lazy(() => import('./components/CommercialSalesWorkspace').then((m) => ({ default: m.CommercialSalesWorkspace })));
const CommercialReportsWorkspace = lazy(() => import('./components/CommercialReportsWorkspace').then((m) => ({ default: m.CommercialReportsWorkspace })));

const WorkspaceFallback: React.FC = () => (
  <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-10 text-center text-sm font-medium text-slate-600 dark:text-[#a8bcb4]">
    جاري تحميل الشاشة...
  </div>
);

const ActiveWorkspace: React.FC = () => {
  const { activeTab, userProfile } = useErp();

  if (!canAccessTab(userProfile ?? undefined, activeTab)) {
    return (
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-10 text-center text-slate-600 dark:text-[#a8bcb4]">
        لا تملك صلاحية الوصول إلى هذه الشاشة.
      </div>
    );
  }

  switch (activeTab) {
    case 'dashboard':
      return <DashboardWorkspace />;
    case 'consignments':
      return <ConsignmentsWorkspace />;
    case 'inventory':
      return <InventoryWorkspace />;
    case 'warehouses':
      return <WarehousesWorkspace />;
    case 'inventory-operations':
      return <InventoryOperationsWorkspace />;
    case 'commercial-purchases':
      return <PurchasingWorkspace />;
    case 'commercial-sales':
      return <CommercialSalesWorkspace />;
    case 'commercial-reports':
      return <CommercialReportsWorkspace />;
    case 'invoices':
      return <InvoiceWorkspace />;
    case 'loans':
      return <LoansWorkspace />;
    case 'settlements':
      return <SettlementsWorkspace />;
    case 'parties':
      return <PartiesDirectory />;
    case 'party-balances':
      return <PartyBalancesWorkspace />;
    case 'items':
      return <ItemsScreen />;
    case 'units':
      return <UnitsScreen />;
    case 'currencies':
      return <CurrenciesScreen />;
    case 'account-groups':
      return <AccountGroupsScreen />;
    case 'customer-groups':
      return <CustomerGroupsScreen />;
    case 'supplier-groups':
      return <SupplierGroupsScreen />;
    case 'chart-of-accounts':
      return <ChartOfAccountsTree />;
    case 'ledger':
      return <AccountsLedger />;
    case 'vouchers':
      return <VouchersAndCashbox />;
    case 'journal-entries':
      return <JournalEntriesWorkspace mode="entry" />;
    case 'journal-report':
      return <JournalEntriesWorkspace mode="report" />;
    case 'reports':
      return <AgencyReports />;
    case 'ai-assistant':
      return <AiAssistantWorkspace />;
    case 'settings':
      return <SystemSettingsWorkspace />;
    case 'invoice-expenses':
      return <InvoiceExpensesWorkspace />;
    case 'sync-management':
      return <SyncManagementWorkspace />;
    case 'recycle-bin':
      return <AdminWorkspace section="recycle-bin" />;
    case 'users-rbac':
      return <AdminWorkspace section="users-rbac" />;
    case 'backup':
      return <AdminWorkspace section="backup" />;
    default:
      return <DashboardWorkspace />;
  }
};

const ErpRouter: React.FC = () => {
  const { authReady, user, isOfflineSession, isPostgresSession } = useErp();

  if (!authReady) {
    return (
      <div className="min-h-screen bg-canvas flex flex-col items-center justify-center gap-3 text-slate-600 dark:text-[#a8bcb4]" dir="rtl">
        <div className="w-11 h-11 rounded-xl bg-[var(--erp-sidebar-bg)] text-emerald-400 flex items-center justify-center shadow-sm">
          <Sprout className="w-5 h-5" />
        </div>
        <div className="text-sm font-semibold text-slate-800 dark:text-[#e6ede9]">جاري تهيئة بيئة FARMER TRUST ERP...</div>
      </div>
    );
  }

  if (!user && !isPostgresSession && !isOfflineSession) {
    return (
      <>
        <AuthScreen />
        <ToastContainer />
      </>
    );
  }

  return (
    <>
      <AppShell>
        <Suspense fallback={<WorkspaceFallback />}>
          <ActiveWorkspace />
        </Suspense>
        <ShortcutsModal />
      </AppShell>
      <ToastContainer />
    </>
  );
};

export default function App() {
  return (
    <ThemeProvider>
      <ErrorBoundary>
        <ErpProvider>
          <ErpRouter />
        </ErpProvider>
      </ErrorBoundary>
    </ThemeProvider>
  );
}
