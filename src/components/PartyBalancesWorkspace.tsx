import React, { useMemo, useState } from 'react';
import { Briefcase, Download, ExternalLink, Printer, Search, Users, Wheat } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { SortState } from '../types/accounting';
import {
  calculateBrokerSummary,
  calculateInvoiceTotals,
  exportToCsv,
  formatDateSlash,
  formatNum,
  isBranchAllowedForRecord,
  nextSortState,
  roundMoney,
  sortTableRows,
} from '../utils/format';
import { useShortcutAction } from '../utils/shortcuts';
import { PaginationControls, usePagination } from './PaginationControls';
import { ReportLetterhead } from './PrintableVoucher';
import { MultiSelectDropdown } from './SearchableSelect';
import { SortableTh } from './SortableTh';

type BalanceSectionTab = 'customers' | 'suppliers' | 'brokers';

interface BalanceRow {
  id: string;
  code: string;
  name: string;
  partyBadge?: string;
  groupId: string;
  groupName: string;
  phone: string;
  currencyLabel: string;
  lastMovementDate: string;
  opening: number;
  debit: number;
  credit: number;
  balance: number;
}

export const PartyBalancesWorkspace: React.FC = () => {
  const {
    farmers,
    creditBuyers,
    brokers,
    supplierGroups,
    customerGroups,
    currencies,
    permittedBranches,
    invoices,
    purchaseInvoices,
    purchaseReturns,
    supplierNotes,
    ownershipConversions,
    commercialSalesInvoices,
    salesReturns,
    vouchers,
    loans,
    settlements,
    can,
    openLedgerForParty,
    notify,
  } = useErp();

  const [section, setSection] = useState<BalanceSectionTab>('customers');
  const [selectedCustomerIds, setSelectedCustomerIds] = useState<string[]>([]);
  const [selectedSupplierIds, setSelectedSupplierIds] = useState<string[]>([]);
  const [selectedBrokerIds, setSelectedBrokerIds] = useState<string[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [selectedBranchIds, setSelectedBranchIds] = useState<string[]>([]);
  const [selectedCurrencies, setSelectedCurrencies] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [hideZeroBalances, setHideZeroBalances] = useState(false);
  const [sortState, setSortState] = useState<SortState<string> | null>(null);

  const canExport = can('export');
  const canPrint = can('print');

  const activeCurrencySet = useMemo(
    () => new Set(selectedCurrencies.map((c) => c.trim().toUpperCase()).filter(Boolean)),
    [selectedCurrencies]
  );

  const branchScoped = useMemo(() => {
    const allow = (branchId?: string) => isBranchAllowedForRecord(branchId, selectedBranchIds, permittedBranches);
    return {
      invoices: invoices.filter((x) => !x.deletedAt && allow(x.branchId)),
      purchaseInvoices: purchaseInvoices.filter((x) => !x.deletedAt && allow(x.branchId)),
      purchaseReturns: purchaseReturns.filter((x) => !x.deletedAt && allow(x.branchId)),
      supplierNotes: supplierNotes.filter((x) => !x.deletedAt && allow(x.branchId)),
      ownershipConversions: ownershipConversions.filter((x) => !x.deletedAt && allow(x.branchId)),
      commercialSalesInvoices: commercialSalesInvoices.filter((x) => !x.deletedAt && allow(x.branchId)),
      salesReturns: salesReturns.filter((x) => !x.deletedAt && allow(x.branchId)),
      vouchers: vouchers.filter((x) => !x.deletedAt && allow(x.branchId)),
      loans: loans.filter((x) => !x.deletedAt && allow(x.branchId)),
      settlements: settlements.filter((x) => !x.deletedAt && allow(x.branchId)),
    };
  }, [
    invoices,
    purchaseInvoices,
    purchaseReturns,
    supplierNotes,
    ownershipConversions,
    commercialSalesInvoices,
    salesReturns,
    vouchers,
    loans,
    settlements,
    selectedBranchIds,
    permittedBranches,
  ]);

  const customerRows = useMemo<BalanceRow[]>(() => {
    const filterByCurrency = activeCurrencySet.size > 0;
    const skipOpening = filterByCurrency || selectedBranchIds.length > 0;
    const matchCur = (code?: string) =>
      !filterByCurrency || activeCurrencySet.has((code || 'YER').trim().toUpperCase());
    const groupMap = new Map(customerGroups.map((g) => [g.id, g.name]));
    const q = searchQuery.trim().toLowerCase();

    return creditBuyers
      .filter((c) => {
        if (selectedCustomerIds.length > 0 && !selectedCustomerIds.includes(c.id)) return false;
        if (selectedGroupIds.length > 0 && !selectedGroupIds.includes(c.groupId)) return false;
        if (
          q &&
          !c.name.toLowerCase().includes(q) &&
          !c.code.toLowerCase().includes(q) &&
          !(c.phone || '').toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .map((c) => {
        const opening = skipOpening ? 0 : roundMoney(Number(c.openingBalance) || 0);
        let debit = opening;
        let credit = 0;
        let lastMovementDate = '';
        const seenCurrencies = new Set<string>();

        const trackDate = (d?: string) => {
          const iso = String(d || '').slice(0, 10);
          if (iso && (!lastMovementDate || iso > lastMovementDate)) lastMovementDate = iso;
        };

        for (const inv of branchScoped.invoices) {
          if (!inv.isPosted || inv.status !== 'posted') continue;
          for (const cl of inv.creditLines || []) {
            if (cl.customerId !== c.id && cl.customerName !== c.name) continue;
            const curCode = (cl.currencyCode || inv.currencyCode || 'YER').trim().toUpperCase();
            if (!matchCur(curCode)) continue;
            seenCurrencies.add(curCode);
            const rate = Number(cl.exchangeRate) || Number(inv.exchangeRate) || 1;
            debit += (Number(cl.qty) * Number(cl.price) + (Number(cl.fees) || 0)) * rate;
            trackDate(cl.date || inv.date);
          }
        }

        for (const v of branchScoped.vouchers) {
          if (!v.isPosted || v.status !== 'posted') continue;
          if (v.partyType !== 'customer') continue;
          if (v.partyId !== c.id && v.partyName !== c.name) continue;
          const curCode = (v.currencyCode || 'YER').trim().toUpperCase();
          if (!matchCur(curCode)) continue;
          seenCurrencies.add(curCode);
          const amt = (Number(v.amount) || 0) * (Number(v.exchangeRate) || 1);
          if (v.type === 'payment') debit += amt;
          else credit += amt;
          trackDate(v.date);
        }

        for (const csi of branchScoped.commercialSalesInvoices) {
          if (!csi.isPosted || csi.status !== 'posted') continue;
          if (csi.customerId !== c.id && csi.customerName !== c.name) continue;
          const curCode = (csi.currencyCode || 'YER').trim().toUpperCase();
          if (!matchCur(curCode)) continue;
          seenCurrencies.add(curCode);
          const rate = Number(csi.exchangeRate) || 1;
          const net = (Number(csi.netTotal) || 0) * rate;
          const paidCash =
            csi.paymentType === 'نقد'
              ? net
              : csi.paymentType === 'مختلط'
                ? Math.min(Number(csi.netTotal) || 0, Number(csi.paidAmount) || 0) * rate
                : 0;
          debit += net;
          credit += paidCash;
          trackDate(csi.date);
        }

        for (const sr of branchScoped.salesReturns) {
          if (!sr.isPosted || sr.status !== 'posted') continue;
          if (sr.customerId !== c.id && sr.customerName !== c.name) continue;
          const curCode = (sr.currencyCode || 'YER').trim().toUpperCase();
          if (!matchCur(curCode)) continue;
          seenCurrencies.add(curCode);
          const amt = (Number(sr.netTotal) || 0) * (Number(sr.exchangeRate) || 1);
          credit += amt;
          if (sr.refundMode === 'cash_refund') debit += amt;
          trackDate(sr.date);
        }

        const balance = roundMoney(debit - credit);
        return {
          id: c.id,
          code: c.code,
          name: c.name,
          partyBadge: c.sourceType === 'supplier' ? 'مورد عميل' : undefined,
          groupId: c.groupId,
          groupName: groupMap.get(c.groupId) || '-',
          phone: c.phone || '-',
          currencyLabel: Array.from(seenCurrencies).join('، ') || currencies[0]?.code || 'YER',
          lastMovementDate,
          opening,
          debit: roundMoney(debit),
          credit: roundMoney(credit),
          balance,
        };
      })
      .filter((r) => !hideZeroBalances || Math.abs(r.balance) > 0.009);
  }, [
    creditBuyers,
    customerGroups,
    currencies,
    branchScoped,
    activeCurrencySet,
    selectedBranchIds.length,
    selectedCustomerIds,
    selectedGroupIds,
    searchQuery,
    hideZeroBalances,
  ]);

  const supplierRows = useMemo<BalanceRow[]>(() => {
    const filterByCurrency = activeCurrencySet.size > 0;
    const skipOpening = filterByCurrency || selectedBranchIds.length > 0;
    const matchCur = (code?: string) =>
      !filterByCurrency || activeCurrencySet.has((code || 'YER').trim().toUpperCase());
    const groupMap = new Map(supplierGroups.map((g) => [g.id, g.name]));
    const q = searchQuery.trim().toLowerCase();

    return farmers
      .filter((f) => {
        if (selectedSupplierIds.length > 0 && !selectedSupplierIds.includes(f.id)) return false;
        if (selectedGroupIds.length > 0 && !selectedGroupIds.includes(f.groupId)) return false;
        if (
          q &&
          !f.name.toLowerCase().includes(q) &&
          !f.code.toLowerCase().includes(q) &&
          !(f.phone || '').toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .map((f) => {
        const opening = skipOpening ? 0 : roundMoney(Number(f.openingBalance) || 0);
        let credit = opening;
        let debit = 0;
        let lastMovementDate = '';
        const seenCurrencies = new Set<string>();

        const trackDate = (d?: string) => {
          const iso = String(d || '').slice(0, 10);
          if (iso && (!lastMovementDate || iso > lastMovementDate)) lastMovementDate = iso;
        };

        for (const inv of branchScoped.invoices) {
          if (inv.farmerId !== f.id || !inv.isPosted || inv.status !== 'posted') continue;
          const curCode = (inv.currencyCode || 'YER').trim().toUpperCase();
          if (!matchCur(curCode)) continue;
          seenCurrencies.add(curCode);
          const t = calculateInvoiceTotals(inv);
          const r = Number(inv.exchangeRate) || 1;
          credit += t.netPayable * r;
          debit += (Number(inv.paidAmount) || 0) * r;
          trackDate(inv.date);
        }

        for (const ln of branchScoped.loans) {
          if (ln.farmerId !== f.id || !ln.isPosted || ln.status !== 'posted') continue;
          const curCode = (ln.currencyCode || 'YER').trim().toUpperCase();
          if (!matchCur(curCode)) continue;
          seenCurrencies.add(curCode);
          debit += (Number(ln.amount) || 0) * (Number(ln.exchangeRate) || 1);
          trackDate(ln.date);
        }

        for (const st of branchScoped.settlements) {
          if (st.farmerId !== f.id || !st.isPosted || st.status !== 'posted') continue;
          const curCode = (st.currencyCode || 'YER').trim().toUpperCase();
          if (!matchCur(curCode)) continue;
          seenCurrencies.add(curCode);
          debit += (Number(st.paidNow) || 0) * (Number(st.exchangeRate) || 1);
          trackDate(st.date);
        }

        for (const v of branchScoped.vouchers) {
          if (!v.isPosted || v.status !== 'posted') continue;
          if (v.partyType !== 'supplier' || v.partyId !== f.id) continue;
          const curCode = (v.currencyCode || 'YER').trim().toUpperCase();
          if (!matchCur(curCode)) continue;
          seenCurrencies.add(curCode);
          const amt = (Number(v.amount) || 0) * (Number(v.exchangeRate) || 1);
          if (v.type === 'payment') debit += amt;
          else credit += amt;
          trackDate(v.date);
        }

        for (const pi of branchScoped.purchaseInvoices) {
          if (!pi.isPosted || pi.status !== 'posted' || pi.supplierId !== f.id) continue;
          const curCode = (pi.currencyCode || 'YER').trim().toUpperCase();
          if (!matchCur(curCode)) continue;
          seenCurrencies.add(curCode);
          const rate = Number(pi.exchangeRate) || 1;
          const net = (Number(pi.netTotal) || 0) * rate;
          const paidCash =
            pi.paymentType === 'نقد'
              ? net
              : pi.paymentType === 'مختلط'
                ? Math.min(Number(pi.netTotal) || 0, Number(pi.paidAmount) || 0) * rate
                : 0;
          credit += net;
          debit += paidCash;
          trackDate(pi.date);
        }

        for (const pr of branchScoped.purchaseReturns) {
          if (!pr.isPosted || pr.status !== 'posted' || pr.supplierId !== f.id) continue;
          const curCode = (pr.currencyCode || 'YER').trim().toUpperCase();
          if (!matchCur(curCode)) continue;
          seenCurrencies.add(curCode);
          const amt = (Number(pr.netTotal) || 0) * (Number(pr.exchangeRate) || 1);
          debit += amt;
          if (pr.settlementMode === 'cash_refund') credit += amt;
          trackDate(pr.date);
        }

        for (const sn of branchScoped.supplierNotes) {
          if (!sn.isPosted || sn.status !== 'posted' || sn.supplierId !== f.id) continue;
          const curCode = (sn.currencyCode || 'YER').trim().toUpperCase();
          if (!matchCur(curCode)) continue;
          seenCurrencies.add(curCode);
          const amt = (Number(sn.amount) || 0) * (Number(sn.exchangeRate) || 1);
          if (sn.noteType === 'debit') debit += amt;
          else credit += amt;
          trackDate(sn.date);
        }

        for (const oc of branchScoped.ownershipConversions) {
          if (!oc.isPosted || oc.status !== 'posted' || oc.farmerId !== f.id) continue;
          const curCode = (oc.currencyCode || 'YER').trim().toUpperCase();
          if (!matchCur(curCode)) continue;
          seenCurrencies.add(curCode);
          const amt = (Number(oc.totalAmount) || 0) * (Number(oc.exchangeRate) || 1);
          credit += amt;
          if (oc.paymentMode === 'cash') debit += amt;
          trackDate(oc.date);
        }

        const balance = roundMoney(credit - debit);
        return {
          id: f.id,
          code: f.code,
          name: f.name,
          groupId: f.groupId,
          groupName: groupMap.get(f.groupId) || '-',
          phone: f.phone || '-',
          currencyLabel: Array.from(seenCurrencies).join('، ') || currencies[0]?.code || 'YER',
          lastMovementDate,
          opening,
          debit: roundMoney(debit),
          credit: roundMoney(credit),
          balance,
        };
      })
      .filter((r) => !hideZeroBalances || Math.abs(r.balance) > 0.009);
  }, [
    farmers,
    supplierGroups,
    currencies,
    branchScoped,
    activeCurrencySet,
    selectedBranchIds.length,
    selectedSupplierIds,
    selectedGroupIds,
    searchQuery,
    hideZeroBalances,
  ]);

  const brokerRows = useMemo<BalanceRow[]>(() => {
    const filterByCurrency = activeCurrencySet.size > 0;
    const skipOpening = filterByCurrency || selectedBranchIds.length > 0;
    const matchCur = (code?: string) =>
      !filterByCurrency || activeCurrencySet.has((code || 'YER').trim().toUpperCase());
    const q = searchQuery.trim().toLowerCase();

    const curInvs = filterByCurrency
      ? branchScoped.invoices.filter((i) => matchCur(i.currencyCode))
      : branchScoped.invoices;
    const curVchs = filterByCurrency
      ? branchScoped.vouchers.filter((v) => matchCur(v.currencyCode))
      : branchScoped.vouchers;

    return brokers
      .filter((b) => {
        if (selectedBrokerIds.length > 0 && !selectedBrokerIds.includes(b.id)) return false;
        if (
          q &&
          !b.name.toLowerCase().includes(q) &&
          !b.code.toLowerCase().includes(q) &&
          !(b.phone || '').toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .map((b) => {
        const sum = calculateBrokerSummary(b, curInvs, curVchs);
        const opening = skipOpening ? 0 : roundMoney(Number(b.openingBalance) || 0);
        const debit = roundMoney(opening + sum.cashSalesDebit + sum.paymentVouchers);
        const credit = roundMoney(sum.discountsCredit + sum.withdrawals + sum.fees + sum.receiptVouchers);
        const balance = roundMoney(debit - credit);

        let lastMovementDate = '';
        const seenCurrencies = new Set<string>();
        const trackDate = (d?: string) => {
          const iso = String(d || '').slice(0, 10);
          if (iso && (!lastMovementDate || iso > lastMovementDate)) lastMovementDate = iso;
        };

        for (const inv of curInvs) {
          if (!inv.isPosted || inv.status !== 'posted') continue;
          const matchesHeader = inv.brokerName === b.name;
          const matchesCashLine = (inv.cashLines || []).some((l) => l.brokerName === b.name);
          if (matchesHeader || matchesCashLine) {
            seenCurrencies.add((inv.currencyCode || 'YER').trim().toUpperCase());
            trackDate(inv.date);
          }
        }
        for (const v of curVchs) {
          if (!v.isPosted || v.status !== 'posted' || v.partyType !== 'broker') continue;
          if (v.partyId === b.id || v.partyName === b.name) {
            seenCurrencies.add((v.currencyCode || 'YER').trim().toUpperCase());
            trackDate(v.date);
          }
        }

        return {
          id: b.id,
          code: b.code,
          name: b.name,
          partyBadge: b.role,
          groupId: b.role,
          groupName: b.role || 'دلال / موظف',
          phone: b.phone || '-',
          currencyLabel: Array.from(seenCurrencies).join('، ') || currencies[0]?.code || 'YER',
          lastMovementDate,
          opening,
          debit,
          credit,
          balance,
        };
      })
      .filter((r) => !hideZeroBalances || Math.abs(r.balance) > 0.009);
  }, [
    brokers,
    currencies,
    branchScoped,
    activeCurrencySet,
    selectedBranchIds.length,
    selectedBrokerIds,
    searchQuery,
    hideZeroBalances,
  ]);

  const activeRows =
    section === 'customers' ? customerRows : section === 'suppliers' ? supplierRows : brokerRows;

  const sortedRows = useMemo(
    () =>
      sortTableRows(activeRows, sortState, {
        code: (r) => r.code,
        name: (r) => r.name,
        groupName: (r) => r.groupName,
        currencyLabel: (r) => r.currencyLabel,
        lastMovementDate: (r) => r.lastMovementDate,
        debit: (r) => r.debit,
        credit: (r) => r.credit,
        balance: (r) => r.balance,
      }),
    [activeRows, sortState]
  );

  const pagination = usePagination(sortedRows, 25);

  const summary = useMemo(() => {
    const totalDebit = roundMoney(sortedRows.reduce((s, r) => s + r.debit, 0));
    const totalCredit = roundMoney(sortedRows.reduce((s, r) => s + r.credit, 0));
    const totalBalance = roundMoney(sortedRows.reduce((s, r) => s + r.balance, 0));
    const positiveCount = sortedRows.filter((r) => r.balance > 0.01).length;
    return { totalDebit, totalCredit, totalBalance, positiveCount };
  }, [sortedRows]);

  const handleExport = () => {
    if (!canExport) {
      notify('error', 'ليس لديك صلاحية تصدير التقارير');
      return;
    }
    const isCust = section === 'customers';
    const isSup = section === 'suppliers';
    const fileName = isCust
      ? 'كشف_أرصدة_العملاء.csv'
      : isSup
        ? 'كشف_أرصدة_الموردين.csv'
        : 'كشف_أرصدة_الموظفين_والدلالين.csv';

    exportToCsv(
      fileName,
      [
        'الكود',
        isCust ? 'العميل' : isSup ? 'المورد / المزارع' : 'الموظف / الدلال',
        isCust || isSup ? 'المجموعة' : 'الدور الوظيفي',
        'العملات',
        'آخر حركة',
        isCust
          ? 'إجمالي المديونية (مدين)'
          : isSup
            ? 'إجمالي المسحوبات والمدفوع (مدين)'
            : 'إجمالي العهد والمبيعات النقدية (مدين)',
        isCust
          ? 'إجمالي التحصيلات (دائن)'
          : isSup
            ? 'إجمالي المستحق له (دائن)'
            : 'إجمالي التوريدات والخصميات (دائن)',
        isCust
          ? 'الرصيد المستحق على العميل'
          : isSup
            ? 'الصافي المستحق للمورد'
            : 'صافي العهدة / الرصيد',
      ],
      sortedRows.map((r) => [
        r.code,
        r.name,
        r.groupName,
        r.currencyLabel,
        r.lastMovementDate ? formatDateSlash(r.lastMovementDate) : '-',
        r.debit,
        r.credit,
        r.balance,
      ])
    );
    notify('success', 'تم تصدير كشف الأرصدة بصيغة CSV');
  };

  useShortcutAction((action) => {
    const tabs: BalanceSectionTab[] = ['customers', 'suppliers', 'brokers'];
    if (action === 'action:export' && canExport) handleExport();
    if (action === 'action:print' && canPrint) window.print();
    if (action === 'tab:next') {
      setSection(tabs[(tabs.indexOf(section) + 1) % tabs.length]);
      setSelectedGroupIds([]);
      setSortState(null);
    }
    if (action === 'tab:prev') {
      setSection(tabs[(tabs.indexOf(section) + tabs.length - 1) % tabs.length]);
      setSelectedGroupIds([]);
      setSortState(null);
    }
  });

  const handleOpenRowLedger = (partyId: string) => {
    openLedgerForParty(
      section === 'customers' ? 'customer' : section === 'suppliers' ? 'supplier' : 'broker',
      partyId
    );
  };

  return (
    <div className="w-full space-y-4">
      {/* Navigation & Filters */}
      <div className="erp-card p-4 space-y-3 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-[#192723] p-1 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setSection('customers');
                setSelectedGroupIds([]);
                setSortState(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                section === 'customers'
                  ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs'
                  : 'text-slate-600 dark:text-[#a8bcb4]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              العملاء ({customerRows.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setSection('suppliers');
                setSelectedGroupIds([]);
                setSortState(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                section === 'suppliers'
                  ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs'
                  : 'text-slate-600 dark:text-[#a8bcb4]'
              }`}
            >
              <Wheat className="w-3.5 h-3.5" />
              الموردون والمزارعون ({supplierRows.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setSection('brokers');
                setSelectedGroupIds([]);
                setSortState(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                section === 'brokers'
                  ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs'
                  : 'text-slate-600 dark:text-[#a8bcb4]'
              }`}
            >
              <Briefcase className="w-3.5 h-3.5" />
              الموظفون والدلالون ({brokerRows.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canExport && (
              <button
                type="button"
                onClick={handleExport}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg text-xs hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                تصدير CSV
              </button>
            )}
            {canPrint && (
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-slate-900 dark:bg-teal-700 text-white rounded-lg text-xs hover:bg-slate-800 dark:hover:bg-teal-600 cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5" />
                طباعة PDF
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-[#22342f]">
          <div className="relative min-w-[200px] flex-1 max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                section === 'customers'
                  ? 'بحث باسم العميل أو الكود...'
                  : section === 'suppliers'
                    ? 'بحث باسم المورد أو الكود...'
                    : 'بحث باسم الموظف / الدلال أو الكود...'
              }
              className="w-full pr-8 pl-2.5 py-1.5 text-xs border border-slate-300 dark:border-[#324942] rounded-lg bg-paper"
            />
          </div>

          {permittedBranches.length > 0 && (
            <div className="w-48">
              <MultiSelectDropdown
                values={selectedBranchIds}
                onChange={setSelectedBranchIds}
                allLabel="كل الفروع المصرح بها"
                searchPlaceholder="بحث الفرع..."
                ariaLabel="تصفية بأكثر من فرع"
                options={permittedBranches.map((b) => ({
                  value: b.id,
                  label: `${b.code} - ${b.name}`,
                }))}
              />
            </div>
          )}

          {/* Filter by multiple accounts */}
          <div className="w-56">
            {section === 'customers' ? (
              <MultiSelectDropdown
                values={selectedCustomerIds}
                onChange={setSelectedCustomerIds}
                allLabel="الفرز بأكثر من حساب (كل العملاء)"
                searchPlaceholder="ابحث واختر أكثر من عميل..."
                ariaLabel="اختيار أكثر من عميل"
                options={creditBuyers.map((c) => ({
                  value: c.id,
                  label: `${c.code} - ${c.name}`,
                  subLabel: c.sourceType === 'supplier' ? 'مورد عميل' : undefined,
                }))}
              />
            ) : section === 'suppliers' ? (
              <MultiSelectDropdown
                values={selectedSupplierIds}
                onChange={setSelectedSupplierIds}
                allLabel="الفرز بأكثر من حساب (كل الموردين)"
                searchPlaceholder="ابحث واختر أكثر من مورد..."
                ariaLabel="اختيار أكثر من مورد"
                options={farmers.map((f) => ({
                  value: f.id,
                  label: `${f.code} - ${f.name}`,
                }))}
              />
            ) : (
              <MultiSelectDropdown
                values={selectedBrokerIds}
                onChange={setSelectedBrokerIds}
                allLabel="الفرز بأكثر من دلال / موظف"
                searchPlaceholder="ابحث واختر أكثر من دلال..."
                ariaLabel="اختيار أكثر من دلال"
                options={brokers.map((b) => ({
                  value: b.id,
                  label: `${b.code} - ${b.name}`,
                  subLabel: b.role,
                }))}
              />
            )}
          </div>

          {section !== 'brokers' && (
            <div className="w-44">
              <MultiSelectDropdown
                values={selectedGroupIds}
                onChange={setSelectedGroupIds}
                allLabel="كل المجموعات"
                searchPlaceholder="بحث المجموعة..."
                ariaLabel="تصفية بالمجموعة"
                options={
                  section === 'customers'
                    ? customerGroups.map((g) => ({ value: g.id, label: g.name }))
                    : supplierGroups.map((g) => ({ value: g.id, label: g.name }))
                }
              />
            </div>
          )}

          <div className="w-44">
            <MultiSelectDropdown
              values={selectedCurrencies}
              onChange={setSelectedCurrencies}
              allLabel="كل العملات"
              searchPlaceholder="بحث العملة..."
              ariaLabel="تصفية بالعملة"
              options={currencies.map((c) => ({
                value: c.code,
                label: `${c.code} - ${c.name}`,
                subLabel: c.symbol,
              }))}
            />
          </div>

          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-[#c7d5cf] cursor-pointer mr-auto whitespace-nowrap">
            <input
              type="checkbox"
              checked={hideZeroBalances}
              onChange={(e) => setHideZeroBalances(e.target.checked)}
              className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            إخفاء الأرصدة الصفرية
          </label>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-[#8fa59d]">
          انقر على أي صف في الجدول أو على زر «فتح الكشف» لفتح كشف الحساب التفصيلي من تاريخ آخر حركة ناقصاً 10 أيام حتى اليوم.
        </p>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 tabular-nums no-print">
        <div className="erp-card p-3.5">
          <div className="text-xs text-slate-500 dark:text-[#8fa59d]">عدد الحسابات المعروضة</div>
          <div className="text-lg font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">
            {formatNum(sortedRows.length)} <span className="text-xs font-normal text-slate-500">({summary.positiveCount} برصيد)</span>
          </div>
        </div>
        <div className="erp-card p-3.5">
          <div className="text-xs text-slate-500 dark:text-[#8fa59d]">
            {section === 'customers'
              ? 'إجمالي المبيعات الآجلة (مدين)'
              : section === 'suppliers'
                ? 'إجمالي المسحوبات والسداد (مدين)'
                : 'إجمالي العهد والمبيعات النقدية (مدين)'}
          </div>
          <div className="text-lg font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">{formatNum(summary.totalDebit)}</div>
        </div>
        <div className="erp-card p-3.5">
          <div className="text-xs text-slate-500 dark:text-[#8fa59d]">
            {section === 'customers'
              ? 'إجمالي التحصيلات (دائن)'
              : section === 'suppliers'
                ? 'إجمالي صافي المبيعات المستحقة (دائن)'
                : 'إجمالي التوريدات والخصميات (دائن)'}
          </div>
          <div className="text-lg font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">{formatNum(summary.totalCredit)}</div>
        </div>
        <div className="erp-card p-3.5">
          <div className="text-xs text-teal-700 dark:text-emerald-400">
            {section === 'customers'
              ? 'صافي ذمم العملاء'
              : section === 'suppliers'
                ? 'صافي أرصدة الموردين'
                : 'صافي عهد الموظفين والدلالين'}
          </div>
          <div className={`text-lg font-bold mt-0.5 ${section === 'customers' ? 'text-rose-700 dark:text-rose-400' : 'text-teal-800 dark:text-emerald-300'}`}>
            {formatNum(summary.totalBalance)}
          </div>
        </div>
      </div>

      {/* Interactive Table */}
      <div className="erp-card overflow-hidden no-print w-full">
        <div className="overflow-x-auto">
          <table className="w-full text-xs tabular-nums">
            <thead className="bg-slate-50 dark:bg-[#192723] border-b border-slate-200 dark:border-[#263934] text-slate-600 dark:text-[#a8bcb4]">
              <tr>
                <SortableTh label="الكود" sortKey="code" sort={sortState} onSort={(k) => setSortState((p) => nextSortState(p, k))} className="px-3 py-2.5 text-right" />
                <SortableTh
                  label={section === 'customers' ? 'العميل' : section === 'suppliers' ? 'المورد / المزارع' : 'الموظف / الدلال'}
                  sortKey="name"
                  sort={sortState}
                  onSort={(k) => setSortState((p) => nextSortState(p, k))}
                  className="px-3 py-2.5 text-right"
                />
                <SortableTh
                  label={section === 'brokers' ? 'الدور الوظيفي' : 'المجموعة'}
                  sortKey="groupName"
                  sort={sortState}
                  onSort={(k) => setSortState((p) => nextSortState(p, k))}
                  className="px-3 py-2.5 text-right"
                />
                <SortableTh label="العملات" sortKey="currencyLabel" sort={sortState} onSort={(k) => setSortState((p) => nextSortState(p, k))} align="center" className="px-3 py-2.5 text-center" />
                <SortableTh label="آخر حركة" sortKey="lastMovementDate" sort={sortState} onSort={(k) => setSortState((p) => nextSortState(p, k))} align="center" className="px-3 py-2.5 text-center" />
                <SortableTh
                  label={section === 'customers' ? 'مدين (مسحوبات)' : section === 'suppliers' ? 'مدين (مسدد/قروض)' : 'مدين (عهد/نقد)'}
                  sortKey="debit"
                  sort={sortState}
                  onSort={(k) => setSortState((p) => nextSortState(p, k))}
                  align="left"
                  className="px-3 py-2.5 text-left"
                />
                <SortableTh
                  label={section === 'customers' ? 'دائن (تحصيلات)' : section === 'suppliers' ? 'دائن (مستحق له)' : 'دائن (توريد/خصم)'}
                  sortKey="credit"
                  sort={sortState}
                  onSort={(k) => setSortState((p) => nextSortState(p, k))}
                  align="left"
                  className="px-3 py-2.5 text-left"
                />
                <SortableTh label="الرصيد الحالي" sortKey="balance" sort={sortState} onSort={(k) => setSortState((p) => nextSortState(p, k))} align="left" className="px-3 py-2.5 text-left" />
                <th className="px-3 py-2.5 text-center">الكشف</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
              {pagination.paginatedItems.map((row) => (
                <tr
                  key={row.id}
                  onClick={() => handleOpenRowLedger(row.id)}
                  className="hover:bg-teal-50/50 dark:hover:bg-[#192723] cursor-pointer transition-colors"
                >
                  <td className="px-3 py-2.5 font-mono text-slate-600 dark:text-[#a8bcb4]">{row.code}</td>
                  <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-[#e6ede9]">
                    {row.name}
                    {row.partyBadge && (
                      <span className="mr-1.5 text-[10px] font-normal text-slate-500 dark:text-[#8fa59d]">({row.partyBadge})</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">{row.groupName}</td>
                  <td className="px-3 py-2.5 text-center font-mono text-[11px]">{row.currencyLabel}</td>
                  <td className="px-3 py-2.5 text-center text-slate-600 dark:text-[#a8bcb4]">
                    {row.lastMovementDate ? formatDateSlash(row.lastMovementDate) : '—'}
                  </td>
                  <td className="px-3 py-2.5 text-left">{formatNum(row.debit)}</td>
                  <td className="px-3 py-2.5 text-left">{formatNum(row.credit)}</td>
                  <td
                    className={`px-3 py-2.5 text-left font-bold ${
                      section === 'customers'
                        ? row.balance > 0
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                        : 'text-teal-800 dark:text-emerald-300'
                    }`}
                  >
                    {formatNum(row.balance)}
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenRowLedger(row.id);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-teal-700/40 dark:border-emerald-700/50 text-teal-800 dark:text-emerald-300 hover:bg-teal-50 dark:hover:bg-emerald-950/40 font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <ExternalLink className="w-3 h-3" />
                      فتح الكشف
                    </button>
                  </td>
                </tr>
              ))}
              {sortedRows.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-slate-400 dark:text-[#738a82]">
                    لا توجد حسابات مطابقة لمعايير البحث والتصفية المحددة
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot className="bg-slate-50 dark:bg-[#192723] border-t border-slate-200 dark:border-[#263934] font-bold">
              <tr>
                <td colSpan={5} className="px-3 py-2.5 text-right">الإجمالي العام ({sortedRows.length} حساب)</td>
                <td className="px-3 py-2.5 text-left">{formatNum(summary.totalDebit)}</td>
                <td className="px-3 py-2.5 text-left">{formatNum(summary.totalCredit)}</td>
                <td className="px-3 py-2.5 text-left text-teal-900 dark:text-emerald-300">{formatNum(summary.totalBalance)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
        <PaginationControls
          page={pagination.page}
          pageSize={pagination.pageSize}
          totalItems={pagination.totalItems}
          totalPages={pagination.totalPages}
          onPageChange={pagination.setPage}
          onPageSizeChange={pagination.setPageSize}
        />
      </div>

      {/* Unpaginated PDF Print Output */}
      <div className="print-only-table bg-white text-slate-900 p-4">
        <ReportLetterhead
          title={
            section === 'customers'
              ? 'كشف أرصدة العملاء وتجار الآجل'
              : section === 'suppliers'
                ? 'كشف أرصدة الموردين والمزارعين'
                : 'كشف أرصدة الموظفين والدلالين'
          }
          subtitle={`عدد الحسابات: ${sortedRows.length} · صافي الإجمالي: ${formatNum(summary.totalBalance)}`}
        />
        <table className="w-full text-xs border-collapse border border-slate-300 tabular-nums">
          <thead className="bg-slate-100">
            <tr>
              <th className="border border-slate-300 px-2 py-1.5 text-right">الكود</th>
              <th className="border border-slate-300 px-2 py-1.5 text-right">
                {section === 'customers' ? 'العميل' : section === 'suppliers' ? 'المورد' : 'الموظف / الدلال'}
              </th>
              <th className="border border-slate-300 px-2 py-1.5 text-right">
                {section === 'brokers' ? 'الدور الوظيفي' : 'المجموعة'}
              </th>
              <th className="border border-slate-300 px-2 py-1.5 text-center">العملات</th>
              <th className="border border-slate-300 px-2 py-1.5 text-center">آخر حركة</th>
              <th className="border border-slate-300 px-2 py-1.5 text-left">مدين</th>
              <th className="border border-slate-300 px-2 py-1.5 text-left">دائن</th>
              <th className="border border-slate-300 px-2 py-1.5 text-left">الرصيد</th>
            </tr>
          </thead>
          <tbody>
            {sortedRows.map((row) => (
              <tr key={row.id}>
                <td className="border border-slate-300 px-2 py-1 font-mono">{row.code}</td>
                <td className="border border-slate-300 px-2 py-1 font-medium">{row.name}</td>
                <td className="border border-slate-300 px-2 py-1">{row.groupName}</td>
                <td className="border border-slate-300 px-2 py-1 text-center font-mono">{row.currencyLabel}</td>
                <td className="border border-slate-300 px-2 py-1 text-center">
                  {row.lastMovementDate ? formatDateSlash(row.lastMovementDate) : '—'}
                </td>
                <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(row.debit)}</td>
                <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(row.credit)}</td>
                <td className="border border-slate-300 px-2 py-1 text-left font-bold">{formatNum(row.balance)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-slate-100 font-bold">
            <tr>
              <td colSpan={5} className="border border-slate-300 px-2 py-1.5">الإجمالي العام</td>
              <td className="border border-slate-300 px-2 py-1.5 text-left">{formatNum(summary.totalDebit)}</td>
              <td className="border border-slate-300 px-2 py-1.5 text-left">{formatNum(summary.totalCredit)}</td>
              <td className="border border-slate-300 px-2 py-1.5 text-left">{formatNum(summary.totalBalance)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
};

