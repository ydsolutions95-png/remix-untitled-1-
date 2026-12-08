import React, { useMemo, useRef, useState } from 'react';
import { BarChart3, Download, ExternalLink, Printer } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useErp } from '../context/ErpContext';
import { useTheme } from '../context/ThemeContext';
import { SortState } from '../types/accounting';
import {
  calculateBrokerSummary,
  calculateInvoiceTotals,
  exportToCsv,
  formatDateSlash,
  formatNum,
  getDefaultDocumentDateRange,
  isBranchAllowedForRecord,
  nextSortState,
  roundMoney,
  sortTableRows,
} from '../utils/format';
import { useShortcutAction } from '../utils/shortcuts';
import { AgencyExtraReports, ExtraReportTab } from './AgencyExtraReports';
import { PrintableSuppliersReport, ReportLetterhead } from './PrintableVoucher';
import { PaginationControls, usePagination } from './PaginationControls';
import { MultiSelectDropdown, SearchableSelect } from './SearchableSelect';
import { SortableTh } from './SortableTh';

type ReportSubTab = 'overview' | 'brokers' | 'parties' | ExtraReportTab;
type ReportSortBy = 'default' | 'total_desc' | 'total_asc' | 'currency';

export const AgencyReports: React.FC = () => {
  const {
    invoices,
    brokers,
    farmers,
    creditBuyers,
    currencies,
    supplierGroups,
    customerGroups,
    vouchers,
    loans,
    settlements,
    permittedBranches,
    systemSettings,
    can,
    openInvoiceById,
    openLedgerForParty,
    notify,
  } = useErp();
  const { activeTheme, isDark } = useTheme();
  const initialDateRange = useMemo(
    () => getDefaultDocumentDateRange(systemSettings, '2026-01-01', new Date().toISOString().slice(0, 10)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const [subTab, setSubTab] = useState<ReportSubTab>('overview');
  const [partiesTab, setPartiesTab] = useState<'customers' | 'suppliers' | 'brokers'>('customers');
  const [fromDate, setFromDate] = useState(initialDateRange.fromDate);
  const [toDate, setToDate] = useState(initialDateRange.toDate);
  const [statusFilter, setStatusFilter] = useState<'all' | 'posted' | 'draft'>('posted');
  const [selectedCurrencies, setSelectedCurrencies] = useState<string[]>([]);
  const [selectedBranchIds, setSelectedBranchIds] = useState<string[]>([]);
  const [selectedBrokerNames, setSelectedBrokerNames] = useState<string[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [selectedCustomerIds, setSelectedCustomerIds] = useState<string[]>([]);
  const [selectedSupplierIds, setSelectedSupplierIds] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState<ReportSortBy>('default');
  const [tableSort, setTableSort] = useState<SortState<string> | null>(null);
  const extraCsvExporterRef = useRef<(() => void) | null>(null);

  const activeCurrencySet = useMemo(
    () => new Set(selectedCurrencies.map((c) => c.trim().toUpperCase()).filter(Boolean)),
    [selectedCurrencies]
  );

  const branchInvoices = useMemo(
    () => invoices.filter((d) => isBranchAllowedForRecord(d.branchId, selectedBranchIds, permittedBranches)),
    [invoices, selectedBranchIds, permittedBranches]
  );
  const branchVouchers = useMemo(
    () => vouchers.filter((d) => isBranchAllowedForRecord(d.branchId, selectedBranchIds, permittedBranches)),
    [vouchers, selectedBranchIds, permittedBranches]
  );
  const branchLoans = useMemo(
    () => loans.filter((d) => isBranchAllowedForRecord(d.branchId, selectedBranchIds, permittedBranches)),
    [loans, selectedBranchIds, permittedBranches]
  );
  const branchSettlements = useMemo(
    () => settlements.filter((d) => isBranchAllowedForRecord(d.branchId, selectedBranchIds, permittedBranches)),
    [settlements, selectedBranchIds, permittedBranches]
  );

  const selectedSupplierGroupIds = useMemo(
    () => selectedGroupIds.filter((id) => supplierGroups.some((g) => g.id === id)),
    [selectedGroupIds, supplierGroups]
  );
  const selectedCustomerGroupIds = useMemo(
    () => selectedGroupIds.filter((id) => customerGroups.some((g) => g.id === id)),
    [selectedGroupIds, customerGroups]
  );

  const filteredInvoices = useMemo(() => {
    const list = branchInvoices.filter((inv) => {
      if (inv.status === 'cancelled' || inv.status === 'reversed') return false;
      if (inv.date < fromDate || inv.date > toDate) return false;
      if (statusFilter === 'posted' && !inv.isPosted) return false;
      if (statusFilter === 'draft' && inv.isPosted) return false;
      if (activeCurrencySet.size > 0 && !activeCurrencySet.has((inv.currencyCode || 'YER').trim().toUpperCase())) {
        return false;
      }
      if (selectedSupplierIds.length > 0 && !selectedSupplierIds.includes(inv.farmerId)) {
        return false;
      }
      if (selectedBrokerNames.length > 0) {
        const invBroker = (inv.brokerName || '').trim();
        const matchesHeaderBroker = Boolean(invBroker) && selectedBrokerNames.includes(invBroker);
        const matchesCashBroker = (inv.cashLines || []).some(
          (cl) => Boolean(cl.brokerName) && selectedBrokerNames.includes((cl.brokerName || '').trim())
        );
        if (!matchesHeaderBroker && !matchesCashBroker) return false;
      }
      if (
        selectedCustomerIds.length > 0 &&
        !(inv.creditLines || []).some((cl) => selectedCustomerIds.includes(cl.customerId))
      ) {
        return false;
      }
      if (selectedGroupIds.length > 0) {
        const farmer = farmers.find((f) => f.id === inv.farmerId);
        const matchesSupplierGroup =
          selectedSupplierGroupIds.length > 0 && farmer ? selectedSupplierGroupIds.includes(farmer.groupId) : false;
        const matchesCustomerGroup =
          selectedCustomerGroupIds.length > 0 &&
          (inv.creditLines || []).some((cl) => {
            const cb = creditBuyers.find((c) => c.id === cl.customerId);
            return cb ? selectedCustomerGroupIds.includes(cb.groupId) : false;
          });
        if (!matchesSupplierGroup && !matchesCustomerGroup) return false;
      }
      return true;
    });
    const preset =
      sortBy === 'total_desc'
        ? [...list].sort(
            (a, b) =>
              calculateInvoiceTotals(b).totalSales * (b.exchangeRate || 1) -
              calculateInvoiceTotals(a).totalSales * (a.exchangeRate || 1)
          )
        : sortBy === 'total_asc'
          ? [...list].sort(
              (a, b) =>
                calculateInvoiceTotals(a).totalSales * (a.exchangeRate || 1) -
                calculateInvoiceTotals(b).totalSales * (b.exchangeRate || 1)
            )
          : sortBy === 'currency'
            ? [...list].sort((a, b) => (a.currencyCode || 'YER').localeCompare(b.currencyCode || 'YER'))
            : list;

    return sortTableRows(preset, tableSort, {
      refNo: (r) => r.refNo,
      date: (r) => r.date,
      farmerName: (r) => r.farmerName,
      defaultItem: (r) => r.defaultItem,
      currencyCode: (r) => r.currencyCode || 'YER',
      totalQty: (r) => calculateInvoiceTotals(r).totalQty,
      totalSales: (r) => calculateInvoiceTotals(r).totalSales,
      appliedCommission: (r) => calculateInvoiceTotals(r).appliedCommission,
      netPayable: (r) => calculateInvoiceTotals(r).netPayable,
      remainingBalance: (r) => calculateInvoiceTotals(r).remainingBalance,
    });
  }, [
    branchInvoices,
    fromDate,
    toDate,
    statusFilter,
    activeCurrencySet,
    selectedSupplierIds,
    selectedBrokerNames,
    selectedCustomerIds,
    selectedGroupIds,
    selectedSupplierGroupIds,
    selectedCustomerGroupIds,
    farmers,
    creditBuyers,
    sortBy,
    tableSort,
  ]);

  const invoicesPagination = usePagination(filteredInvoices, 25);

  const kpis = useMemo(() => {
    let totalSales = 0;
    let totalQty = 0;
    let cashSales = 0;
    let creditSales = 0;
    let commission = 0;
    let expenses = 0;
    let netPayable = 0;
    let paid = 0;
    let remaining = 0;

    for (const inv of filteredInvoices) {
      const t = calculateInvoiceTotals(inv);
      const rate = inv.exchangeRate || 1;
      totalQty += t.totalQty;
      totalSales += t.totalSales * rate;
      cashSales += t.cashTotal * rate;
      creditSales += t.creditTotal * rate;
      commission += t.appliedCommission * rate;
      expenses += t.totalExpenses * rate;
      netPayable += t.netPayable * rate;
      paid += (inv.paidAmount || 0) * rate;
      remaining += t.remainingBalance * rate;
    }

    return {
      totalQty,
      totalSales: roundMoney(totalSales),
      cashSales: roundMoney(cashSales),
      creditSales: roundMoney(creditSales),
      commission: roundMoney(commission),
      expenses: roundMoney(expenses),
      netPayable: roundMoney(netPayable),
      paid: roundMoney(paid),
      remaining: roundMoney(remaining),
    };
  }, [filteredInvoices]);

  const produceAnalysis = useMemo(() => {
    const map = new Map<string, { item: string; qty: number; value: number }>();
    for (const inv of filteredInvoices) {
      const rate = inv.exchangeRate || 1;
      for (const l of inv.cashLines) {
        const cur = map.get(l.item) || { item: l.item, qty: 0, value: 0 };
        cur.qty += Number(l.qty) || 0;
        cur.value += Number(l.qty) * Number(l.price) * (l.exchangeRate || rate);
        map.set(l.item, cur);
      }
      for (const l of inv.creditLines) {
        const cur = map.get(l.item) || { item: l.item, qty: 0, value: 0 };
        cur.qty += Number(l.qty) || 0;
        cur.value += Number(l.qty) * Number(l.price) * (l.exchangeRate || rate);
        map.set(l.item, cur);
      }
    }
    const list = Array.from(map.values()).map((x) => ({ ...x, value: roundMoney(x.value) }));
    if (sortBy === 'total_asc') {
      list.sort((a, b) => a.value - b.value);
    } else {
      list.sort((a, b) => b.value - a.value);
    }
    const grandTotal = list.reduce((s, r) => s + r.value, 0) || 1;
    return list.map((x) => ({
      ...x,
      sharePct: roundMoney((x.value / grandTotal) * 100),
    }));
  }, [filteredInvoices, sortBy]);

  const currencyTotals = useMemo(() => {
    const map = new Map<string, { currencyCode: string; count: number; totalSales: number; commission: number; netPayable: number }>();
    for (const inv of filteredInvoices) {
      const code = (inv.currencyCode || 'YER').trim().toUpperCase();
      const t = calculateInvoiceTotals(inv);
      const cur = map.get(code) || { currencyCode: code, count: 0, totalSales: 0, commission: 0, netPayable: 0 };
      cur.count += 1;
      cur.totalSales = roundMoney(cur.totalSales + t.totalSales);
      cur.commission = roundMoney(cur.commission + t.appliedCommission);
      cur.netPayable = roundMoney(cur.netPayable + t.netPayable);
      map.set(code, cur);
    }
    return Array.from(map.values()).sort((a, b) => a.currencyCode.localeCompare(b.currencyCode));
  }, [filteredInvoices]);

  const brokerSummaries = useMemo(() => {
    const periodVouchers = branchVouchers.filter(
      (v) =>
        v.date >= fromDate &&
        v.date <= toDate &&
        (activeCurrencySet.size === 0 || activeCurrencySet.has((v.currencyCode || 'YER').trim().toUpperCase()))
    );
    const targetBrokers = brokers.filter(
      (b) => selectedBrokerNames.length === 0 || selectedBrokerNames.includes(b.name.trim())
    );
    const list = targetBrokers.map((b) => ({
      broker: b,
      summary: calculateBrokerSummary(b, filteredInvoices, periodVouchers),
    }));
    const preset =
      sortBy === 'total_desc'
        ? [...list].sort((a, b) => b.summary.balance - a.summary.balance)
        : sortBy === 'total_asc'
          ? [...list].sort((a, b) => a.summary.balance - b.summary.balance)
          : list;
    return sortTableRows(preset, tableSort, {
      code: (x) => x.broker.code,
      name: (x) => x.broker.name,
      qty: (x) => x.summary.qty,
      cashSalesDebit: (x) => x.summary.cashSalesDebit,
      discountsCredit: (x) => x.summary.discountsCredit,
      withdrawals: (x) => x.summary.withdrawals,
      fees: (x) => x.summary.fees,
      receiptVouchers: (x) => x.summary.receiptVouchers,
      paymentVouchers: (x) => x.summary.paymentVouchers,
      balance: (x) => x.summary.balance,
    });
  }, [brokers, filteredInvoices, branchVouchers, fromDate, toDate, activeCurrencySet, selectedBrokerNames, sortBy, tableSort]);

  const netBrokersBalance = useMemo(
    () => roundMoney(brokerSummaries.reduce((s, x) => s + x.summary.balance, 0)),
    [brokerSummaries]
  );

  const farmerBalances = useMemo(() => {
    const filterByCurrency = activeCurrencySet.size > 0;
    const skipOpening = filterByCurrency || selectedBranchIds.length > 0;
    const matchCur = (code?: string) => !filterByCurrency || activeCurrencySet.has((code || 'YER').trim().toUpperCase());
    const targetFarmers = farmers.filter((f) => {
      if (selectedSupplierIds.length > 0 && !selectedSupplierIds.includes(f.id)) return false;
      if (selectedSupplierGroupIds.length > 0 && !selectedSupplierGroupIds.includes(f.groupId)) return false;
      return true;
    });

    const list = targetFarmers.map((f) => {
      let credit = skipOpening ? 0 : Number(f.openingBalance) || 0;
      let debit = 0;
      const seenCurrencies = new Set<string>();
      for (const inv of branchInvoices.filter((i) => !i.deletedAt && i.farmerId === f.id && i.isPosted && i.status === 'posted')) {
        if (!matchCur(inv.currencyCode)) continue;
        seenCurrencies.add((inv.currencyCode || 'YER').toUpperCase());
        const t = calculateInvoiceTotals(inv);
        const r = Number(inv.exchangeRate) || 1;
        credit += t.netPayable * r;
        debit += (inv.paidAmount || 0) * r;
      }
      for (const ln of branchLoans.filter((l) => !l.deletedAt && l.farmerId === f.id && l.isPosted && l.status === 'posted')) {
        if (!matchCur(ln.currencyCode)) continue;
        seenCurrencies.add((ln.currencyCode || 'YER').toUpperCase());
        debit += (Number(ln.amount) || 0) * (Number(ln.exchangeRate) || 1);
      }
      for (const st of branchSettlements.filter((s) => !s.deletedAt && s.farmerId === f.id && s.isPosted && s.status === 'posted')) {
        if (!matchCur(st.currencyCode)) continue;
        seenCurrencies.add((st.currencyCode || 'YER').toUpperCase());
        debit += (Number(st.paidNow) || 0) * (Number(st.exchangeRate) || 1);
      }
      for (const v of branchVouchers.filter((x) => !x.deletedAt && x.partyType === 'supplier' && x.partyId === f.id && x.isPosted && x.status === 'posted')) {
        if (!matchCur(v.currencyCode)) continue;
        seenCurrencies.add((v.currencyCode || 'YER').toUpperCase());
        const amt = (Number(v.amount) || 0) * (Number(v.exchangeRate) || 1);
        if (v.type === 'payment') debit += amt;
        else credit += amt;
      }
      return {
        farmer: f,
        currencyLabel: Array.from(seenCurrencies).join(', ') || 'YER',
        debit: roundMoney(debit),
        credit: roundMoney(credit),
        balance: roundMoney(credit - debit),
      };
    });
    const preset =
      sortBy === 'total_desc'
        ? [...list].sort((a, b) => b.balance - a.balance)
        : sortBy === 'total_asc'
          ? [...list].sort((a, b) => a.balance - b.balance)
          : sortBy === 'currency'
            ? [...list].sort((a, b) => a.currencyLabel.localeCompare(b.currencyLabel))
            : list;
    return sortTableRows(preset, tableSort, {
      name: (r) => r.farmer.name,
      debit: (r) => r.debit,
      credit: (r) => r.credit,
      balance: (r) => r.balance,
    });
  }, [farmers, branchInvoices, branchLoans, branchSettlements, branchVouchers, activeCurrencySet, selectedBranchIds, selectedSupplierIds, selectedSupplierGroupIds, sortBy, tableSort]);

  const customerBalances = useMemo(() => {
    const filterByCurrency = activeCurrencySet.size > 0;
    const skipOpening = filterByCurrency || selectedBranchIds.length > 0;
    const matchCur = (code?: string) => !filterByCurrency || activeCurrencySet.has((code || 'YER').trim().toUpperCase());
    const targetCustomers = creditBuyers.filter((c) => {
      if (selectedCustomerIds.length > 0 && !selectedCustomerIds.includes(c.id)) return false;
      if (selectedCustomerGroupIds.length > 0 && !selectedCustomerGroupIds.includes(c.groupId)) return false;
      return true;
    });

    const list = targetCustomers.map((c) => {
      let debit = skipOpening ? 0 : Number(c.openingBalance) || 0;
      let credit = 0;
      const seenCurrencies = new Set<string>();
      for (const inv of branchInvoices.filter((i) => !i.deletedAt && i.isPosted && i.status === 'posted')) {
        for (const cl of inv.creditLines.filter((l) => l.customerId === c.id)) {
          const curCode = cl.currencyCode || inv.currencyCode || 'YER';
          if (!matchCur(curCode)) continue;
          seenCurrencies.add(curCode.toUpperCase());
          debit += (Number(cl.qty) * Number(cl.price) + (Number(cl.fees) || 0)) * (Number(cl.exchangeRate) || Number(inv.exchangeRate) || 1);
        }
      }
      for (const v of branchVouchers.filter((x) => !x.deletedAt && x.partyType === 'customer' && x.partyId === c.id && x.isPosted && x.status === 'posted')) {
        if (!matchCur(v.currencyCode)) continue;
        seenCurrencies.add((v.currencyCode || 'YER').toUpperCase());
        const amt = (Number(v.amount) || 0) * (Number(v.exchangeRate) || 1);
        if (v.type === 'payment') debit += amt;
        else credit += amt;
      }
      return {
        customer: c,
        currencyLabel: Array.from(seenCurrencies).join(', ') || 'YER',
        debit: roundMoney(debit),
        credit: roundMoney(credit),
        balance: roundMoney(debit - credit),
      };
    });
    const preset =
      sortBy === 'total_desc'
        ? [...list].sort((a, b) => b.balance - a.balance)
        : sortBy === 'total_asc'
          ? [...list].sort((a, b) => a.balance - b.balance)
          : sortBy === 'currency'
            ? [...list].sort((a, b) => a.currencyLabel.localeCompare(b.currencyLabel))
            : list;
    return sortTableRows(preset, tableSort, {
      name: (r) => r.customer.name,
      debit: (r) => r.debit,
      credit: (r) => r.credit,
      balance: (r) => r.balance,
    });
  }, [creditBuyers, branchInvoices, branchVouchers, activeCurrencySet, selectedBranchIds, selectedCustomerIds, selectedCustomerGroupIds, sortBy, tableSort]);

  const brokerPartyBalances = useMemo(() => {
    const filterByCurrency = activeCurrencySet.size > 0;
    const skipOpening = filterByCurrency || selectedBranchIds.length > 0;
    const matchCur = (code?: string) => !filterByCurrency || activeCurrencySet.has((code || 'YER').trim().toUpperCase());
    const postedInvs = branchInvoices.filter((i) => !i.deletedAt && i.isPosted && i.status === 'posted' && matchCur(i.currencyCode));
    const postedVchs = branchVouchers.filter((v) => !v.deletedAt && v.isPosted && v.status === 'posted' && matchCur(v.currencyCode));
    const targetBrokers = brokers.filter(
      (b) => !b.deletedAt && (selectedBrokerNames.length === 0 || selectedBrokerNames.includes(b.name.trim()))
    );
    const list = targetBrokers.map((b) => {
      const opening = skipOpening ? 0 : Number(b.openingBalance) || 0;
      const summary = calculateBrokerSummary({ ...b, openingBalance: opening }, postedInvs, postedVchs);
      const debit = roundMoney(opening + summary.cashSalesDebit + summary.paymentVouchers);
      const credit = roundMoney(summary.discountsCredit + summary.withdrawals + summary.fees + summary.receiptVouchers);
      return {
        broker: b,
        debit,
        credit,
        balance: summary.balance,
        summary,
      };
    });
    const preset =
      sortBy === 'total_desc'
        ? [...list].sort((a, b) => b.balance - a.balance)
        : sortBy === 'total_asc'
          ? [...list].sort((a, b) => a.balance - b.balance)
          : list;
    return sortTableRows(preset, tableSort, {
      name: (r) => r.broker.name,
      debit: (r) => r.debit,
      credit: (r) => r.credit,
      balance: (r) => r.balance,
    });
  }, [brokers, branchInvoices, branchVouchers, activeCurrencySet, selectedBranchIds, selectedBrokerNames, sortBy, tableSort]);

  const totalCustomerReceivables = useMemo(
    () => roundMoney(customerBalances.reduce((s, x) => s + Math.max(0, x.balance), 0)),
    [customerBalances]
  );

  const handleExport = () => {
    if (!can('export')) {
      notify('error', 'ليس لديك صلاحية تصدير التقارير');
      return;
    }
    if (
      subTab !== 'overview' &&
      subTab !== 'brokers' &&
      subTab !== 'parties' &&
      extraCsvExporterRef.current
    ) {
      extraCsvExporterRef.current();
      return;
    }
    if (subTab === 'brokers') {
      exportToCsv(
        `أرصدة_الدلالين_${fromDate}_${toDate}.csv`,
        ['الكود', 'الدلال', 'الكمية', 'مبيعات نقدية (مدين)', 'خصميات', 'مسحوبات', 'رسوم', 'سندات قبض', 'سندات صرف', 'الرصيد النهائي'],
        brokerSummaries.map(({ broker, summary }) => [
          broker.code,
          broker.name,
          summary.qty,
          summary.cashSalesDebit,
          summary.discountsCredit,
          summary.withdrawals,
          summary.fees,
          summary.receiptVouchers,
          summary.paymentVouchers,
          summary.balance,
        ])
      );
    } else if (subTab === 'parties') {
      exportToCsv(
        `أرصدة_المزارعين_والعملاء_والدلالين_${toDate}.csv`,
        ['النوع', 'الكود', 'الاسم', 'مدين', 'دائن', 'الرصيد'],
        [
          ...customerBalances.map((c) => [c.customer.sourceType === 'supplier' ? 'مورد عميل' : 'عميل/تاجر', c.customer.code, c.customer.name, c.debit, c.credit, c.balance]),
          ...farmerBalances.map((f) => ['مزارع/مورد', f.farmer.code, f.farmer.name, f.debit, f.credit, f.balance]),
          ...brokerPartyBalances.map((b) => [b.broker.role || 'دلال/موظف', b.broker.code, b.broker.name, b.debit, b.credit, b.balance]),
        ]
      );
    } else {
      exportToCsv(
        `تقرير_الوكالة_${fromDate}_${toDate}.csv`,
        ['المرجع', 'التاريخ', 'المزارع', 'الصنف', 'الكمية', 'النقد', 'الآجل', 'إجمالي المبيعات', 'العمولة', 'المصاريف', 'الصافي', 'المدفوع', 'المتبقي'],
        filteredInvoices.map((inv) => {
          const t = calculateInvoiceTotals(inv);
          return [
            inv.refNo,
            formatDateSlash(inv.date),
            inv.farmerName,
            inv.defaultItem,
            t.totalQty,
            t.cashTotal,
            t.creditTotal,
            t.totalSales,
            t.appliedCommission,
            t.totalExpenses,
            t.netPayable,
            inv.paidAmount,
            t.remainingBalance,
          ];
        })
      );
    }
    notify('success', 'تم تصدير التقرير بصيغة CSV بنجاح');
  };

  useShortcutAction((action) => {
    if (action === 'action:export') handleExport();
    if (action === 'action:print') {
      if (!can('print')) {
        notify('error', 'ليس لديك صلاحية طباعة التقارير');
        return;
      }
      window.print();
    }
  });

  return (
    <div className="space-y-5">
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 space-y-3 no-print">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1 bg-slate-100 dark:bg-[#192723] p-1 rounded-lg">
            {(
              [
                ['overview', 'نظرة عامة والتحليلات'],
                ['brokers', 'حسابات الدلالين'],
                ['parties', 'أرصدة الأطراف'],
                ['currencies', 'تقرير العملات'],
                ['fees', 'تقرير الرسوم'],
                ['customer-sales', 'مبيعات عميل'],
                ['customer-sales-detailed', 'مبيعات عميل تفصيلي'],
                ['customer-invoices', 'فواتير عميل'],
                ['supplier-invoices', 'فواتير الموردين'],
                ['supplier-invoices-detailed', 'فواتير الموردين تفصيلي'],
              ] as [ReportSubTab, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setSubTab(id);
                  setTableSort(null);
                }}
                className={`px-2.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                  subTab === id
                    ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs'
                    : 'text-slate-600 dark:text-[#a8bcb4]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            {can('export') && (
              <button onClick={handleExport} className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-[#324942] dark:text-[#d0ded8] rounded-lg text-xs hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer whitespace-nowrap shrink-0">
                <Download className="w-3.5 h-3.5" />
                تصدير CSV (Alt+E)
              </button>
            )}
            {can('print') && (
              <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 dark:bg-teal-700 text-white rounded-lg text-xs hover:bg-slate-800 dark:hover:bg-teal-600 cursor-pointer whitespace-nowrap shrink-0">
                <Printer className="w-3.5 h-3.5" />
                طباعة PDF (F8)
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-[#22342f]">
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="border border-slate-300 dark:border-[#324942] bg-paper dark:text-[#e6ede9] rounded-lg px-2.5 py-1.5 text-xs tabular-nums" />
          <span className="text-xs text-slate-400">إلى</span>
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="border border-slate-300 dark:border-[#324942] bg-paper dark:text-[#e6ede9] rounded-lg px-2.5 py-1.5 text-xs tabular-nums" />
          {permittedBranches.length > 0 && (
            <div className="w-44">
              <MultiSelectDropdown
                values={selectedBranchIds}
                onChange={setSelectedBranchIds}
                allLabel="كل الفروع المصرح بها"
                searchPlaceholder="بحث الفرع..."
                ariaLabel="تصفية بالفروع"
                options={permittedBranches.map((b) => ({
                  value: b.id,
                  label: b.name,
                  subLabel: b.code,
                }))}
              />
            </div>
          )}
          <div className="w-36">
            <SearchableSelect
              value={statusFilter}
              onChange={(val) => setStatusFilter(val as 'all' | 'posted' | 'draft')}
              ariaLabel="حالة الفواتير"
              options={[
                { value: 'all', label: 'جميع الفواتير' },
                { value: 'posted', label: 'المرحلة فقط' },
                { value: 'draft', label: 'المسودات فقط' },
              ]}
            />
          </div>
          <div className="w-40">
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
          <div className="w-44">
            <MultiSelectDropdown
              values={selectedGroupIds}
              onChange={setSelectedGroupIds}
              allLabel="كل المجموعات"
              searchPlaceholder="بحث المجموعة..."
              ariaLabel="تصفية بالمجموعة"
              options={[
                ...supplierGroups.map((g) => ({ value: g.id, label: g.name, subLabel: 'موردين' })),
                ...customerGroups.map((g) => ({ value: g.id, label: g.name, subLabel: 'عملاء' })),
              ]}
            />
          </div>
          <div className="w-48">
            <MultiSelectDropdown
              values={selectedCustomerIds}
              onChange={setSelectedCustomerIds}
              allLabel="الفرز بأكثر من عميل"
              searchPlaceholder="بحث العميل..."
              ariaLabel="الفرز بأكثر من عميل"
              options={creditBuyers.map((c) => ({
                value: c.id,
                label: `${c.code} - ${c.name}`,
              }))}
            />
          </div>
          <div className="w-48">
            <MultiSelectDropdown
              values={selectedSupplierIds}
              onChange={setSelectedSupplierIds}
              allLabel="الفرز بأكثر من مورد"
              searchPlaceholder="بحث المورد..."
              ariaLabel="الفرز بأكثر من مورد"
              options={farmers.map((f) => ({
                value: f.id,
                label: `${f.code} - ${f.name}`,
              }))}
            />
          </div>
          <div className="w-48">
            <MultiSelectDropdown
              values={selectedBrokerNames}
              onChange={setSelectedBrokerNames}
              allLabel="الفرز بأكثر من دلال"
              searchPlaceholder="بحث الدلال..."
              ariaLabel="الفرز بأكثر من دلال"
              options={brokers.map((b) => ({
                value: b.name,
                label: `${b.code} - ${b.name}`,
                subLabel: b.role,
              }))}
            />
          </div>
          <div className="w-40">
            <SearchableSelect
              value={sortBy}
              onChange={(val) => setSortBy(val as ReportSortBy)}
              ariaLabel="الفرز"
              options={[
                { value: 'default', label: 'الترتيب الافتراضي' },
                { value: 'total_desc', label: 'الفرز بالمجموع (الأعلى)' },
                { value: 'total_asc', label: 'الفرز بالمجموع (الأقل)' },
                { value: 'currency', label: 'الفرز حسب العملة' },
              ]}
            />
          </div>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 tabular-nums no-print">
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-[#8fa59d]">إجمالي المبيعات</div>
          <div className="text-lg font-bold text-slate-900 dark:text-[#e6ede9] mt-1">{formatNum(kpis.totalSales)}</div>
          <div className="text-[11px] text-slate-500 dark:text-[#8fa59d] mt-1">الكمية: {formatNum(kpis.totalQty)} وحدة</div>
        </div>
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-[#8fa59d]">عمولة الوكالة</div>
          <div className="text-lg font-bold text-teal-800 dark:text-emerald-400 mt-1">{formatNum(kpis.commission)}</div>
          <div className="text-[11px] text-slate-500 dark:text-[#8fa59d] mt-1">مصروفات: {formatNum(kpis.expenses)}</div>
        </div>
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-[#8fa59d]">صافي مستحق المزارعين</div>
          <div className="text-lg font-bold text-slate-900 dark:text-[#e6ede9] mt-1">{formatNum(kpis.netPayable)}</div>
          <div className="text-[11px] text-slate-500 dark:text-[#8fa59d] mt-1">المسدد: {formatNum(kpis.paid)}</div>
        </div>
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-[#8fa59d]">المتبقي للمزارعين</div>
          <div className="text-lg font-bold text-amber-700 dark:text-amber-400 mt-1">{formatNum(kpis.remaining)}</div>
          <div className="text-[11px] text-slate-500 dark:text-[#8fa59d] mt-1">الفواتير: {filteredInvoices.length}</div>
        </div>
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-[#8fa59d]">صافي عهد الدلالين</div>
          <div className="text-lg font-bold text-teal-800 dark:text-emerald-300 mt-1">{formatNum(netBrokersBalance)}</div>
          <div className="text-[11px] text-slate-500 dark:text-[#8fa59d] mt-1">عدد الدلالين: {brokers.length}</div>
        </div>
        <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-[#8fa59d]">إجمالي ذمم العملاء</div>
          <div className="text-lg font-bold text-rose-700 dark:text-rose-400 mt-1">{formatNum(totalCustomerReceivables)}</div>
          <div className="text-[11px] text-slate-500 dark:text-[#8fa59d] mt-1">العملاء: {creditBuyers.length}</div>
        </div>
      </div>

      {subTab === 'overview' && (
        <>
          {/* Produce Analysis Chart + Table */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 no-print">
            <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-5">
              <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-[#e6ede9] text-sm mb-4">
                <BarChart3 className="w-4 h-4 text-teal-700 dark:text-emerald-400" />
                تحليل مبيعات الأصناف الزراعية
              </div>
              <div className="h-64" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={produceAnalysis.slice(0, 8)}>
                    <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#243732' : '#e2e8f0'} />
                    <XAxis dataKey="item" tick={{ fontSize: 11, fill: isDark ? '#c7d5cf' : '#33423c' }} />
                    <YAxis tick={{ fontSize: 11, fill: isDark ? '#8fa59d' : '#64756e' }} />
                    <Tooltip
                      formatter={(v) => formatNum(Number(v ?? 0))}
                      contentStyle={{
                        fontSize: '12px',
                        borderRadius: '10px',
                        backgroundColor: isDark ? '#14201d' : '#ffffff',
                        borderColor: isDark ? '#2b3f3a' : '#dfe5e2',
                        color: isDark ? '#e6ede9' : '#0e221d',
                      }}
                    />
                    <Bar dataKey="value" name="قيمة المبيعات" fill={activeTheme.accentHex} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-5">
              <h3 className="font-bold text-slate-900 dark:text-[#e6ede9] text-sm mb-3">ترتيب الأصناف حسب القيمة والكمية والحصة %</h3>
              <div className="overflow-y-auto max-h-64">
                <table className="w-full text-xs tabular-nums">
                  <thead className="bg-slate-50 dark:bg-[#192723] text-slate-600 dark:text-[#a8bcb4]">
                    <tr>
                      <th className="px-3 py-2 text-right">الصنف</th>
                      <th className="px-3 py-2 text-left">الكمية المباعة</th>
                      <th className="px-3 py-2 text-left">قيمة المبيعات</th>
                      <th className="px-3 py-2 text-left">النسبة %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                    {produceAnalysis.map((row) => (
                      <tr key={row.item}>
                        <td className="px-3 py-2 font-medium text-slate-900 dark:text-[#e6ede9]">{row.item}</td>
                        <td className="px-3 py-2 text-left">{formatNum(row.qty)}</td>
                        <td className="px-3 py-2 text-left font-bold text-teal-800 dark:text-emerald-400">{formatNum(row.value)}</td>
                        <td className="px-3 py-2 text-left text-slate-600 dark:text-[#a8bcb4]">{row.sharePct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {currencyTotals.length > 0 && (
            <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 no-print">
              <h3 className="font-bold text-slate-900 dark:text-[#e6ede9] text-xs mb-2.5">إجماليات الفواتير حسب العملة</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs tabular-nums">
                {currencyTotals.map((ct) => (
                  <div key={ct.currencyCode} className="p-3 rounded-lg bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] flex flex-col gap-1">
                    <div className="flex items-center justify-between font-bold text-slate-900 dark:text-[#e6ede9]">
                      <span className="font-mono">{ct.currencyCode}</span>
                      <span className="text-[11px] font-normal text-slate-500 dark:text-[#8fa59d]">{ct.count} فاتورة</span>
                    </div>
                    <div className="flex justify-between text-slate-600 dark:text-[#a8bcb4]">
                      <span>المبيعات:</span>
                      <strong className="text-slate-900 dark:text-[#e6ede9]">{formatNum(ct.totalSales)}</strong>
                    </div>
                    <div className="flex justify-between text-slate-600 dark:text-[#a8bcb4]">
                      <span>صافي المستحق:</span>
                      <strong className="text-teal-700 dark:text-emerald-400">{formatNum(ct.netPayable)}</strong>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Invoices quick drilldown list */}
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 no-print">
            <h3 className="font-bold text-slate-900 dark:text-[#e6ede9] text-sm mb-3">فواتير الفترة (انقر لفتح الفاتورة)</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs tabular-nums">
                <thead className="bg-slate-50 dark:bg-[#192723] text-slate-600 dark:text-[#a8bcb4]">
                  <tr>
                    <SortableTh label="المرجع" sortKey="refNo" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} className="px-3 py-2 text-right" />
                    <SortableTh label="التاريخ" sortKey="date" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} className="px-3 py-2 text-right" />
                    <SortableTh label="المزارع" sortKey="farmerName" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} className="px-3 py-2 text-right" />
                    <SortableTh label="الصنف" sortKey="defaultItem" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} className="px-3 py-2 text-right" />
                    <SortableTh label="العملة" sortKey="currencyCode" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="center" className="px-3 py-2 text-center" />
                    <SortableTh label="العدد" sortKey="totalQty" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="px-3 py-2 text-left" />
                    <SortableTh label="الإجمالي" sortKey="totalSales" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="px-3 py-2 text-left" />
                    <SortableTh label="العمولة" sortKey="appliedCommission" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="px-3 py-2 text-left" />
                    <SortableTh label="الصافي" sortKey="netPayable" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="px-3 py-2 text-left" />
                    <SortableTh label="المتبقي" sortKey="remainingBalance" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="px-3 py-2 text-left" />
                    <th className="px-3 py-2 text-center">فتح</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                  {invoicesPagination.paginatedItems.map((inv) => {
                    const t = calculateInvoiceTotals(inv);
                    return (
                      <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                        <td className="px-3 py-2 font-mono font-bold">{inv.refNo}</td>
                        <td className="px-3 py-2">{formatDateSlash(inv.date)}</td>
                        <td className="px-3 py-2 font-medium">{inv.farmerName}</td>
                        <td className="px-3 py-2">{inv.defaultItem}</td>
                        <td className="px-3 py-2 text-center font-mono text-[11px]">{inv.currencyCode || 'YER'}</td>
                        <td className="px-3 py-2 text-left">{formatNum(t.totalQty)}</td>
                        <td className="px-3 py-2 text-left">{formatNum(t.totalSales)}</td>
                        <td className="px-3 py-2 text-left">{formatNum(t.appliedCommission)}</td>
                        <td className="px-3 py-2 text-left font-semibold">{formatNum(t.netPayable)}</td>
                        <td className="px-3 py-2 text-left font-bold text-teal-800 dark:text-emerald-400">{formatNum(t.remainingBalance)}</td>
                        <td className="px-3 py-2 text-center">
                          <button onClick={() => openInvoiceById(inv.id)} className="text-teal-700 dark:text-emerald-400 hover:text-teal-900 cursor-pointer">
                            <ExternalLink className="w-3.5 h-3.5 inline" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <PaginationControls
              page={invoicesPagination.page}
              pageSize={invoicesPagination.pageSize}
              totalItems={invoicesPagination.totalItems}
              totalPages={invoicesPagination.totalPages}
              onPageChange={invoicesPagination.setPage}
              onPageSizeChange={invoicesPagination.setPageSize}
            />
          </div>
          <div className="print-only-table bg-white text-slate-900 p-4">
            <PrintableSuppliersReport invoices={filteredInvoices} fromDate={fromDate} toDate={toDate} />
          </div>
        </>
      )}

      {subTab === 'brokers' && (
        <>
          <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 no-print">
            <h3 className="font-bold text-slate-900 dark:text-[#e6ede9] text-sm mb-3">ملخص حسابات وأرصدة الدلالين (عهد المبيعات النقدية والتوريدات)</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs tabular-nums">
                <thead className="bg-slate-50 dark:bg-[#192723] text-slate-600 dark:text-[#a8bcb4]">
                  <tr>
                    <SortableTh label="الكود" sortKey="code" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} className="px-3 py-2 text-right" />
                    <SortableTh label="الدلال / المندوب" sortKey="name" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} className="px-3 py-2 text-right" />
                    <SortableTh label="الكمية" sortKey="qty" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="px-3 py-2 text-left" />
                    <SortableTh label="مبيعات نقدية (عليه)" sortKey="cashSalesDebit" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="px-3 py-2 text-left" />
                    <SortableTh label="خصميات" sortKey="discountsCredit" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="px-3 py-2 text-left" />
                    <SortableTh label="مسحوبات" sortKey="withdrawals" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="px-3 py-2 text-left" />
                    <SortableTh label="رسوم" sortKey="fees" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="px-3 py-2 text-left" />
                    <SortableTh label="قبض (توريد)" sortKey="receiptVouchers" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="px-3 py-2 text-left" />
                    <SortableTh label="صرف (عهدة)" sortKey="paymentVouchers" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="px-3 py-2 text-left" />
                    <SortableTh label="الرصيد النهائي" sortKey="balance" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="px-3 py-2 text-left" />
                    <th className="px-3 py-2 text-center">الكشف</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                  {brokerSummaries.map(({ broker, summary }) => (
                    <tr key={broker.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                      <td className="px-3 py-2 font-mono">{broker.code}</td>
                      <td className="px-3 py-2 font-semibold">{broker.name}</td>
                      <td className="px-3 py-2 text-left">{formatNum(summary.qty)}</td>
                      <td className="px-3 py-2 text-left">{formatNum(summary.cashSalesDebit)}</td>
                      <td className="px-3 py-2 text-left">{formatNum(summary.discountsCredit)}</td>
                      <td className="px-3 py-2 text-left">{formatNum(summary.withdrawals)}</td>
                      <td className="px-3 py-2 text-left">{formatNum(summary.fees)}</td>
                      <td className="px-3 py-2 text-left text-emerald-700 dark:text-emerald-400">{formatNum(summary.receiptVouchers)}</td>
                      <td className="px-3 py-2 text-left text-rose-700 dark:text-rose-400">{formatNum(summary.paymentVouchers)}</td>
                      <td className="px-3 py-2 text-left font-bold text-teal-800 dark:text-emerald-300">{formatNum(summary.balance)}</td>
                      <td className="px-3 py-2 text-center">
                        <button
                          onClick={() => openLedgerForParty('broker', broker.id)}
                          className="text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          فتح الكشف
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="print-only-table bg-white text-slate-900 p-4">
            <ReportLetterhead
              title="تقرير حسابات وأرصدة الدلالين"
              subtitle={`الفترة من ${formatDateSlash(fromDate)} إلى ${formatDateSlash(toDate)}`}
            />
            <table className="w-full text-xs border-collapse border border-slate-300 tabular-nums">
              <thead className="bg-slate-100">
                <tr>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">الكود</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">الدلال</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">الكمية</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">مبيعات نقدية</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">خصميات</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">مسحوبات</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">رسوم</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">قبض</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">صرف</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">الرصيد</th>
                </tr>
              </thead>
              <tbody>
                {brokerSummaries.map(({ broker, summary }) => (
                  <tr key={broker.id}>
                    <td className="border border-slate-300 px-2 py-1 font-mono">{broker.code}</td>
                    <td className="border border-slate-300 px-2 py-1">{broker.name}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(summary.qty)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(summary.cashSalesDebit)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(summary.discountsCredit)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(summary.withdrawals)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(summary.fees)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(summary.receiptVouchers)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(summary.paymentVouchers)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left font-bold">{formatNum(summary.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {subTab === 'parties' && (
        <>
          <div className="w-full bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 space-y-4 no-print">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-[#22342f] pb-3">
              <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-[#192723] p-1 rounded-lg">
                {(
                  [
                    ['customers', `العملاء (${customerBalances.length})`],
                    ['suppliers', `الموردون والمزارعون (${farmerBalances.length})`],
                    ['brokers', `الموظفون والدلالون (${brokerPartyBalances.length})`],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setPartiesTab(id);
                      setTableSort(null);
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap shrink-0 ${
                      partiesTab === id
                        ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs'
                        : 'text-slate-600 dark:text-[#a8bcb4]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="text-xs text-slate-500 dark:text-[#8fa59d] tabular-nums">
                {partiesTab === 'customers' && `إجمالي الذمم: ${formatNum(roundMoney(customerBalances.reduce((s, r) => s + r.balance, 0)))}`}
                {partiesTab === 'suppliers' && `صافي مستحقات الموردين: ${formatNum(roundMoney(farmerBalances.reduce((s, r) => s + r.balance, 0)))}`}
                {partiesTab === 'brokers' && `صافي عهد الدلالين والموظفين: ${formatNum(roundMoney(brokerPartyBalances.reduce((s, r) => s + r.balance, 0)))}`}
              </div>
            </div>

            {partiesTab === 'customers' && (
              <div className="overflow-x-auto w-full">
                <table className="w-full text-xs tabular-nums">
                  <thead className="bg-slate-50 dark:bg-[#192723] text-slate-600 dark:text-[#a8bcb4]">
                    <tr>
                      <SortableTh label="العميل" sortKey="name" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} className="px-3 py-2.5 text-right" />
                      <SortableTh label="مسحوبات آجلة (مدين)" sortKey="debit" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="px-3 py-2.5 text-left" />
                      <SortableTh label="تحصيلات (دائن)" sortKey="credit" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="px-3 py-2.5 text-left" />
                      <SortableTh label="المديونية / الصافي" sortKey="balance" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="px-3 py-2.5 text-left" />
                      <th className="px-3 py-2.5 text-center">الكشف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                    {customerBalances.map(({ customer, debit, credit, balance }) => (
                      <tr key={customer.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                        <td className="px-3 py-2.5 font-medium">{customer.code} - {customer.name}{customer.sourceType === 'supplier' ? ' (مورد عميل)' : ''}</td>
                        <td className="px-3 py-2.5 text-left">{formatNum(debit)}</td>
                        <td className="px-3 py-2.5 text-left">{formatNum(credit)}</td>
                        <td className="px-3 py-2.5 text-left font-bold text-rose-700 dark:text-rose-400">{formatNum(balance)}</td>
                        <td className="px-3 py-2.5 text-center">
                          <button type="button" onClick={() => openLedgerForParty('customer', customer.id)} className="text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer">
                            الكشف
                          </button>
                        </td>
                      </tr>
                    ))}
                    {customerBalances.length === 0 && (
                      <tr><td colSpan={5} className="px-3 py-8 text-center text-slate-400">لا توجد أرصدة عملاء مطابقة</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {partiesTab === 'suppliers' && (
              <div className="overflow-x-auto w-full">
                <table className="w-full text-xs tabular-nums">
                  <thead className="bg-slate-50 dark:bg-[#192723] text-slate-600 dark:text-[#a8bcb4]">
                    <tr>
                      <SortableTh label="المورد / المزارع" sortKey="name" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} className="px-3 py-2.5 text-right" />
                      <SortableTh label="مسدد / قروض (مدين)" sortKey="debit" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="px-3 py-2.5 text-left" />
                      <SortableTh label="مستحق له (دائن)" sortKey="credit" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="px-3 py-2.5 text-left" />
                      <SortableTh label="الصافي" sortKey="balance" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="px-3 py-2.5 text-left" />
                      <th className="px-3 py-2.5 text-center">الكشف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                    {farmerBalances.map(({ farmer, debit, credit, balance }) => (
                      <tr key={farmer.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                        <td className="px-3 py-2.5 font-medium">{farmer.code} - {farmer.name}</td>
                        <td className="px-3 py-2.5 text-left">{formatNum(debit)}</td>
                        <td className="px-3 py-2.5 text-left">{formatNum(credit)}</td>
                        <td className="px-3 py-2.5 text-left font-bold text-teal-800 dark:text-emerald-300">{formatNum(balance)}</td>
                        <td className="px-3 py-2.5 text-center">
                          <button type="button" onClick={() => openLedgerForParty('supplier', farmer.id)} className="text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer">
                            الكشف
                          </button>
                        </td>
                      </tr>
                    ))}
                    {farmerBalances.length === 0 && (
                      <tr><td colSpan={5} className="px-3 py-8 text-center text-slate-400">لا توجد أرصدة موردين مطابقة</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {partiesTab === 'brokers' && (
              <div className="overflow-x-auto w-full">
                <table className="w-full text-xs tabular-nums">
                  <thead className="bg-slate-50 dark:bg-[#192723] text-slate-600 dark:text-[#a8bcb4]">
                    <tr>
                      <SortableTh label="الموظف / الدلال" sortKey="name" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} className="px-3 py-2.5 text-right" />
                      <th className="px-3 py-2.5 text-right">الدور</th>
                      <SortableTh label="عليه (مبيعات/عهد)" sortKey="debit" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="px-3 py-2.5 text-left" />
                      <SortableTh label="له (توريدات/خصميات)" sortKey="credit" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="px-3 py-2.5 text-left" />
                      <SortableTh label="الرصيد النهائي" sortKey="balance" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="px-3 py-2.5 text-left" />
                      <th className="px-3 py-2.5 text-center">الكشف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                    {brokerPartyBalances.map(({ broker, debit, credit, balance }) => (
                      <tr key={broker.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                        <td className="px-3 py-2.5 font-medium">{broker.code} - {broker.name}</td>
                        <td className="px-3 py-2.5 text-slate-600 dark:text-[#a8bcb4]">{broker.role || 'دلال'}</td>
                        <td className="px-3 py-2.5 text-left">{formatNum(debit)}</td>
                        <td className="px-3 py-2.5 text-left">{formatNum(credit)}</td>
                        <td className="px-3 py-2.5 text-left font-bold text-teal-800 dark:text-emerald-300">{formatNum(balance)}</td>
                        <td className="px-3 py-2.5 text-center">
                          <button type="button" onClick={() => openLedgerForParty('broker', broker.id)} className="text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer">
                            الكشف
                          </button>
                        </td>
                      </tr>
                    ))}
                    {brokerPartyBalances.length === 0 && (
                      <tr><td colSpan={6} className="px-3 py-8 text-center text-slate-400">لا توجد أرصدة دلالين مطابقة</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="print-only-table bg-white text-slate-900 p-4 space-y-6">
            <ReportLetterhead
              title="تقرير أرصدة العملاء والموردين والدلالين"
              subtitle={`حتى تاريخ ${formatDateSlash(toDate)}`}
            />
            <div>
              <h4 className="font-bold text-sm mb-2">أولاً: أرصدة العملاء وتجار الآجل</h4>
              <table className="w-full text-xs border-collapse border border-slate-300 tabular-nums">
                <thead className="bg-slate-100">
                  <tr>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">العميل</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">مسحوبات آجلة</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">تحصيلات</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">المديونية</th>
                  </tr>
                </thead>
                <tbody>
                  {customerBalances.map(({ customer, debit, credit, balance }) => (
                    <tr key={customer.id}>
                      <td className="border border-slate-300 px-2 py-1">{customer.code} - {customer.name}</td>
                      <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(debit)}</td>
                      <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(credit)}</td>
                      <td className="border border-slate-300 px-2 py-1 text-left font-bold">{formatNum(balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <h4 className="font-bold text-sm mb-2">ثانياً: أرصدة المزارعين والموردين</h4>
              <table className="w-full text-xs border-collapse border border-slate-300 tabular-nums">
                <thead className="bg-slate-100">
                  <tr>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">المورد</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">مسدد / قروض</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">مستحق له</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">الصافي</th>
                  </tr>
                </thead>
                <tbody>
                  {farmerBalances.map(({ farmer, debit, credit, balance }) => (
                    <tr key={farmer.id}>
                      <td className="border border-slate-300 px-2 py-1">{farmer.code} - {farmer.name}</td>
                      <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(debit)}</td>
                      <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(credit)}</td>
                      <td className="border border-slate-300 px-2 py-1 text-left font-bold">{formatNum(balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <h4 className="font-bold text-sm mb-2">ثالثاً: أرصدة الموظفين والدلالين</h4>
              <table className="w-full text-xs border-collapse border border-slate-300 tabular-nums">
                <thead className="bg-slate-100">
                  <tr>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">الموظف / الدلال</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">عليه</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">له</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">الرصيد</th>
                  </tr>
                </thead>
                <tbody>
                  {brokerPartyBalances.map(({ broker, debit, credit, balance }) => (
                    <tr key={broker.id}>
                      <td className="border border-slate-300 px-2 py-1">{broker.code} - {broker.name}</td>
                      <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(debit)}</td>
                      <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(credit)}</td>
                      <td className="border border-slate-300 px-2 py-1 text-left font-bold">{formatNum(balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {subTab !== 'overview' && subTab !== 'brokers' && subTab !== 'parties' && (
        <AgencyExtraReports
          reportType={subTab}
          fromDate={fromDate}
          toDate={toDate}
          selectedCurrencies={selectedCurrencies}
          selectedCustomerIds={selectedCustomerIds}
          selectedSupplierIds={selectedSupplierIds}
          selectedSupplierGroupIds={selectedSupplierGroupIds}
          selectedCustomerGroupIds={selectedCustomerGroupIds}
          selectedBranchIds={selectedBranchIds}
          selectedBrokerNames={selectedBrokerNames}
          includeDrafts={statusFilter !== 'posted'}
          onRegisterCsvExporter={(fn) => {
            extraCsvExporterRef.current = fn;
          }}
        />
      )}
    </div>
  );
};
