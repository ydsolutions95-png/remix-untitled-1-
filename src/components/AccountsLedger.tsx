import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Download,
  ExternalLink,
  Printer,
  Search,
  Wallet,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { SortState } from '../types/accounting';
import {
  calculateBrokerSummary,
  calculateInvoiceTotals,
  computeGeneralLedgerStatement,
  computeTrialBalance,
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
import { ReportLetterhead } from './PrintableVoucher';
import { PaginationControls, usePagination } from './PaginationControls';
import { MultiSelectDropdown, SearchableSelect } from './SearchableSelect';
import { SortableTh } from './SortableTh';

type LedgerTab = 'party' | 'general-ledger' | 'trial-balance' | 'income-statement' | 'balance-sheet';
type LedgerSortBy = 'default' | 'balance_desc' | 'balance_asc' | 'currency';
type PartyKind = 'supplier' | 'customer' | 'broker' | 'account';

interface StatementRow {
  id: string;
  date: string;
  docType: 'opening' | 'invoice' | 'voucher' | 'loan' | 'settlement' | 'journal';
  docId?: string;
  refNo: string;
  currencyCode?: string;
  description: string;
  debit: number;
  credit: number;
  balance: number;
}

interface AccountBalanceSummaryRow {
  id: string;
  code: string;
  name: string;
  groupName: string;
  currencyLabel: string;
  debit: number;
  credit: number;
  balance: number;
  subBadge?: string;
}

export const AccountsLedger: React.FC = () => {
  const {
    farmers,
    creditBuyers,
    supplierGroups,
    customerGroups,
    accountGroups,
    currencies,
    brokers,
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
    chartAccounts,
    journalEntries,
    permittedBranches,
    systemSettings,
    can,
    canGoBack,
    backTargetLabel,
    goBack,
    preselectedLedgerTarget,
    setPreselectedLedgerTarget,
    openInvoiceById,
    openVoucherForParty,
    notify,
  } = useErp();

  const defaultRange = useMemo(
    () => getDefaultDocumentDateRange(systemSettings, '2026-01-01', new Date().toISOString().slice(0, 10)),
    [systemSettings]
  );

  const [subTab, setSubTab] = useState<LedgerTab>('party');
  const [pageView, setPageView] = useState<'balances' | 'statement'>('balances');
  const [partyType, setPartyType] = useState<PartyKind>('supplier');
  const [selectedPartyId, setSelectedPartyId] = useState<string>('');
  const [selectedGlAccountId, setSelectedGlAccountId] = useState<string>('');
  const [selectedCurrencies, setSelectedCurrencies] = useState<string[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [selectedBranchIds, setSelectedBranchIds] = useState<string[]>([]);
  const [balanceSearch, setBalanceSearch] = useState('');
  const [hideZeroBalances, setHideZeroBalances] = useState(false);
  const [sortBy, setSortBy] = useState<LedgerSortBy>('default');
  const [tableSort, setTableSort] = useState<SortState<string> | null>(null);
  const [fromDate, setFromDate] = useState(defaultRange.fromDate);
  const [toDate, setToDate] = useState(defaultRange.toDate);

  const canExport = can('export');
  const canPrint = can('print');
  const canCreateVoucher = can('create');

  const leafAccounts = useMemo(
    () => chartAccounts.filter((a) => !a.isGroup && !a.deletedAt),
    [chartAccounts]
  );

  const filteredFarmers = useMemo(() => {
    if (selectedGroupIds.length === 0) return farmers;
    return farmers.filter((f) => selectedGroupIds.includes(f.groupId));
  }, [farmers, selectedGroupIds]);

  const filteredCustomers = useMemo(() => {
    if (selectedGroupIds.length === 0) return creditBuyers;
    return creditBuyers.filter((c) => selectedGroupIds.includes(c.groupId));
  }, [creditBuyers, selectedGroupIds]);

  const filteredGeneralAccounts = useMemo(() => {
    if (selectedGroupIds.length === 0) return leafAccounts;
    return leafAccounts.filter((a) => selectedGroupIds.includes(a.groupId));
  }, [leafAccounts, selectedGroupIds]);

  useEffect(() => {
    if (preselectedLedgerTarget) {
      setSubTab('party');
      setPartyType(preselectedLedgerTarget.partyType);
      setSelectedPartyId(preselectedLedgerTarget.partyId);
      if (preselectedLedgerTarget.fromDate) setFromDate(preselectedLedgerTarget.fromDate);
      if (preselectedLedgerTarget.toDate) setToDate(preselectedLedgerTarget.toDate);
      setPageView('statement');
      setTableSort(null);
      setPreselectedLedgerTarget(null);
    }
  }, [preselectedLedgerTarget, setPreselectedLedgerTarget]);

  useEffect(() => {
    if (partyType === 'supplier') {
      if (filteredFarmers.length > 0 && !filteredFarmers.some((f) => f.id === selectedPartyId)) {
        setSelectedPartyId(filteredFarmers[0].id);
      }
    } else if (partyType === 'customer') {
      if (filteredCustomers.length > 0 && !filteredCustomers.some((c) => c.id === selectedPartyId)) {
        setSelectedPartyId(filteredCustomers[0].id);
      }
    } else if (partyType === 'broker') {
      if (brokers.length > 0 && !brokers.some((b) => b.id === selectedPartyId)) {
        setSelectedPartyId(brokers[0].id);
      }
    } else if (partyType === 'account') {
      if (filteredGeneralAccounts.length > 0 && !filteredGeneralAccounts.some((a) => a.id === selectedPartyId)) {
        setSelectedPartyId(filteredGeneralAccounts[0].id);
      }
    }
  }, [partyType, filteredFarmers, filteredCustomers, brokers, filteredGeneralAccounts, selectedPartyId]);

  useEffect(() => {
    if (!selectedGlAccountId && leafAccounts.length > 0) {
      setSelectedGlAccountId(leafAccounts[0].id);
    }
  }, [leafAccounts, selectedGlAccountId]);

  const activeCurrencySet = useMemo(
    () => new Set(selectedCurrencies.map((c) => c.trim().toUpperCase()).filter(Boolean)),
    [selectedCurrencies]
  );

  // Branch-filtered collections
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
      journalEntries: journalEntries.filter((x) => !x.deletedAt && allow(x.branchId)),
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
    journalEntries,
    selectedBranchIds,
    permittedBranches,
  ]);

  // 0. Balances summary list for subTab === 'party' && pageView === 'balances'
  const balancesRows = useMemo<AccountBalanceSummaryRow[]>(() => {
    const filterByCurrency = activeCurrencySet.size > 0;
    const filterByBranch = selectedBranchIds.length > 0;
    const skipOpening = filterByCurrency || filterByBranch;
    const matchCur = (code?: string) =>
      !filterByCurrency || activeCurrencySet.has((code || 'YER').trim().toUpperCase());
    const q = balanceSearch.trim().toLowerCase();

    let rows: AccountBalanceSummaryRow[] = [];

    if (partyType === 'supplier') {
      const grpMap = new Map(supplierGroups.map((g) => [g.id, g.name]));
      rows = filteredFarmers
        .filter(
          (f) =>
            !q ||
            f.name.toLowerCase().includes(q) ||
            f.code.toLowerCase().includes(q) ||
            (f.phone || '').toLowerCase().includes(q)
        )
        .map((f) => {
          const opening = skipOpening ? 0 : roundMoney(Number(f.openingBalance) || 0);
          let credit = opening;
          let debit = 0;
          const seen = new Set<string>();

          for (const inv of branchScoped.invoices) {
            if (!inv.isPosted || inv.status !== 'posted' || inv.farmerId !== f.id) continue;
            if (toDate && inv.date > toDate) continue;
            const cur = (inv.currencyCode || 'YER').trim().toUpperCase();
            if (!matchCur(cur)) continue;
            seen.add(cur);
            const t = calculateInvoiceTotals(inv);
            const rate = Number(inv.exchangeRate) || 1;
            credit += t.netPayable * rate;
            debit += (Number(inv.paidAmount) || 0) * rate;
          }
          for (const ln of branchScoped.loans) {
            if (!ln.isPosted || ln.status !== 'posted' || ln.farmerId !== f.id) continue;
            if (toDate && ln.date > toDate) continue;
            const cur = (ln.currencyCode || 'YER').trim().toUpperCase();
            if (!matchCur(cur)) continue;
            seen.add(cur);
            debit += (Number(ln.amount) || 0) * (Number(ln.exchangeRate) || 1);
          }
          for (const st of branchScoped.settlements) {
            if (!st.isPosted || st.status !== 'posted' || st.farmerId !== f.id) continue;
            if (toDate && st.date > toDate) continue;
            const cur = (st.currencyCode || 'YER').trim().toUpperCase();
            if (!matchCur(cur)) continue;
            seen.add(cur);
            debit += (Number(st.paidNow) || 0) * (Number(st.exchangeRate) || 1);
          }
          for (const v of branchScoped.vouchers) {
            if (!v.isPosted || v.status !== 'posted' || v.partyType !== 'supplier' || v.partyId !== f.id) continue;
            if (toDate && v.date > toDate) continue;
            const cur = (v.currencyCode || 'YER').trim().toUpperCase();
            if (!matchCur(cur)) continue;
            seen.add(cur);
            const amt = (Number(v.amount) || 0) * (Number(v.exchangeRate) || 1);
            if (v.type === 'payment') debit += amt;
            else credit += amt;
          }
          for (const pi of branchScoped.purchaseInvoices) {
            if (!pi.isPosted || pi.status !== 'posted' || pi.supplierId !== f.id) continue;
            if (toDate && pi.date > toDate) continue;
            const cur = (pi.currencyCode || 'YER').trim().toUpperCase();
            if (!matchCur(cur)) continue;
            seen.add(cur);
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
          }
          for (const pr of branchScoped.purchaseReturns) {
            if (!pr.isPosted || pr.status !== 'posted' || pr.supplierId !== f.id) continue;
            if (toDate && pr.date > toDate) continue;
            const cur = (pr.currencyCode || 'YER').trim().toUpperCase();
            if (!matchCur(cur)) continue;
            seen.add(cur);
            const amt = (Number(pr.netTotal) || 0) * (Number(pr.exchangeRate) || 1);
            debit += amt;
            if (pr.settlementMode === 'cash_refund') credit += amt;
          }
          for (const sn of branchScoped.supplierNotes) {
            if (!sn.isPosted || sn.status !== 'posted' || sn.supplierId !== f.id) continue;
            if (toDate && sn.date > toDate) continue;
            const cur = (sn.currencyCode || 'YER').trim().toUpperCase();
            if (!matchCur(cur)) continue;
            seen.add(cur);
            const amt = (Number(sn.amount) || 0) * (Number(sn.exchangeRate) || 1);
            if (sn.noteType === 'debit') debit += amt;
            else credit += amt;
          }
          for (const oc of branchScoped.ownershipConversions) {
            if (!oc.isPosted || oc.status !== 'posted' || oc.farmerId !== f.id) continue;
            if (toDate && oc.date > toDate) continue;
            const cur = (oc.currencyCode || 'YER').trim().toUpperCase();
            if (!matchCur(cur)) continue;
            seen.add(cur);
            const amt = (Number(oc.totalAmount) || 0) * (Number(oc.exchangeRate) || 1);
            credit += amt;
            if (oc.paymentMode === 'cash') debit += amt;
          }

          return {
            id: f.id,
            code: f.code,
            name: f.name,
            groupName: grpMap.get(f.groupId) || '-',
            currencyLabel: Array.from(seen).join('، ') || currencies[0]?.code || 'YER',
            debit: roundMoney(debit),
            credit: roundMoney(credit),
            balance: roundMoney(credit - debit),
          };
        });
    } else if (partyType === 'customer') {
      const grpMap = new Map(customerGroups.map((g) => [g.id, g.name]));
      rows = filteredCustomers
        .filter(
          (c) =>
            !q ||
            c.name.toLowerCase().includes(q) ||
            c.code.toLowerCase().includes(q) ||
            (c.phone || '').toLowerCase().includes(q)
        )
        .map((c) => {
          const opening = skipOpening ? 0 : roundMoney(Number(c.openingBalance) || 0);
          let debit = opening;
          let credit = 0;
          const seen = new Set<string>();

          for (const inv of branchScoped.invoices) {
            if (!inv.isPosted || inv.status !== 'posted') continue;
            if (toDate && inv.date > toDate) continue;
            for (const cl of inv.creditLines || []) {
              if (cl.customerId !== c.id && cl.customerName !== c.name) continue;
              const cur = (cl.currencyCode || inv.currencyCode || 'YER').trim().toUpperCase();
              if (!matchCur(cur)) continue;
              seen.add(cur);
              debit +=
                (Number(cl.qty) * Number(cl.price) + (Number(cl.fees) || 0)) *
                (Number(cl.exchangeRate) || Number(inv.exchangeRate) || 1);
            }
          }
          for (const v of branchScoped.vouchers) {
            if (!v.isPosted || v.status !== 'posted' || v.partyType !== 'customer') continue;
            if (v.partyId !== c.id && v.partyName !== c.name) continue;
            if (toDate && v.date > toDate) continue;
            const cur = (v.currencyCode || 'YER').trim().toUpperCase();
            if (!matchCur(cur)) continue;
            seen.add(cur);
            const amt = (Number(v.amount) || 0) * (Number(v.exchangeRate) || 1);
            if (v.type === 'payment') debit += amt;
            else credit += amt;
          }
          for (const csi of branchScoped.commercialSalesInvoices) {
            if (!csi.isPosted || csi.status !== 'posted') continue;
            if (csi.customerId !== c.id && csi.customerName !== c.name) continue;
            if (toDate && csi.date > toDate) continue;
            const cur = (csi.currencyCode || 'YER').trim().toUpperCase();
            if (!matchCur(cur)) continue;
            seen.add(cur);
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
          }
          for (const sr of branchScoped.salesReturns) {
            if (!sr.isPosted || sr.status !== 'posted') continue;
            if (sr.customerId !== c.id && sr.customerName !== c.name) continue;
            if (toDate && sr.date > toDate) continue;
            const cur = (sr.currencyCode || 'YER').trim().toUpperCase();
            if (!matchCur(cur)) continue;
            seen.add(cur);
            const amt = (Number(sr.netTotal) || 0) * (Number(sr.exchangeRate) || 1);
            credit += amt;
            if (sr.refundMode === 'cash_refund') debit += amt;
          }

          return {
            id: c.id,
            code: c.code,
            name: c.name,
            subBadge: c.sourceType === 'supplier' ? 'مورد عميل' : undefined,
            groupName: grpMap.get(c.groupId) || '-',
            currencyLabel: Array.from(seen).join('، ') || currencies[0]?.code || 'YER',
            debit: roundMoney(debit),
            credit: roundMoney(credit),
            balance: roundMoney(debit - credit),
          };
        });
    } else if (partyType === 'broker') {
      const invs = branchScoped.invoices.filter((i) => !toDate || i.date <= toDate);
      const vchs = branchScoped.vouchers.filter((v) => !toDate || v.date <= toDate);
      const curFilteredInvs = !filterByCurrency
        ? invs
        : invs.filter((i) => matchCur(i.currencyCode));
      const curFilteredVchs = !filterByCurrency
        ? vchs
        : vchs.filter((v) => matchCur(v.currencyCode));

      rows = brokers
        .filter(
          (b) =>
            !q ||
            b.name.toLowerCase().includes(q) ||
            b.code.toLowerCase().includes(q) ||
            (b.phone || '').toLowerCase().includes(q)
        )
        .map((b) => {
          const sum = calculateBrokerSummary(b, curFilteredInvs, curFilteredVchs);
          const opening = skipOpening ? 0 : roundMoney(Number(b.openingBalance) || 0);
          const debit = roundMoney(opening + sum.cashSalesDebit + sum.paymentVouchers);
          const credit = roundMoney(sum.discountsCredit + sum.withdrawals + sum.fees + sum.receiptVouchers);
          return {
            id: b.id,
            code: b.code,
            name: b.name,
            groupName: b.role || 'دلال / موظف',
            currencyLabel: currencies[0]?.code || 'YER',
            debit,
            credit,
            balance: roundMoney(debit - credit),
          };
        });
    } else {
      const grpMap = new Map(accountGroups.map((g) => [g.id, g.name]));
      rows = filteredGeneralAccounts
        .filter(
          (a) =>
            !q ||
            a.name.toLowerCase().includes(q) ||
            a.code.toLowerCase().includes(q)
        )
        .map((a) => {
          const gl = computeGeneralLedgerStatement({
            account: a,
            journalEntries: branchScoped.journalEntries,
            fromDate,
            toDate,
            currencyCodes: selectedCurrencies,
          });
          const debit = roundMoney(gl.rows.reduce((s, r) => s + r.debit, 0));
          const credit = roundMoney(gl.rows.reduce((s, r) => s + r.credit, 0));
          return {
            id: a.id,
            code: a.code,
            name: a.name,
            groupName: `${a.category} · ${grpMap.get(a.groupId) || '-'}`,
            currencyLabel: currencies[0]?.code || 'YER',
            debit,
            credit,
            balance: gl.closing,
          };
        });
    }

    if (hideZeroBalances) {
      rows = rows.filter((r) => Math.abs(r.balance) > 0.009);
    }

    const preset =
      sortBy === 'balance_desc'
        ? [...rows].sort((a, b) => b.balance - a.balance)
        : sortBy === 'balance_asc'
          ? [...rows].sort((a, b) => a.balance - b.balance)
          : sortBy === 'currency'
            ? [...rows].sort((a, b) => a.currencyLabel.localeCompare(b.currencyLabel))
            : rows;

    return sortTableRows(preset, tableSort, {
      code: (r) => r.code,
      name: (r) => r.name,
      groupName: (r) => r.groupName,
      currencyLabel: (r) => r.currencyLabel,
      debit: (r) => r.debit,
      credit: (r) => r.credit,
      balance: (r) => r.balance,
    });
  }, [
    partyType,
    filteredFarmers,
    filteredCustomers,
    brokers,
    filteredGeneralAccounts,
    supplierGroups,
    customerGroups,
    accountGroups,
    currencies,
    branchScoped,
    activeCurrencySet,
    selectedBranchIds,
    selectedCurrencies,
    balanceSearch,
    hideZeroBalances,
    fromDate,
    toDate,
    sortBy,
    tableSort,
  ]);

  const balancesPagination = usePagination(balancesRows, 25);
  const balancesTotals = useMemo(
    () => ({
      debit: roundMoney(balancesRows.reduce((s, r) => s + r.debit, 0)),
      credit: roundMoney(balancesRows.reduce((s, r) => s + r.credit, 0)),
      balance: roundMoney(balancesRows.reduce((s, r) => s + r.balance, 0)),
    }),
    [balancesRows]
  );

  // 1. Sub-ledger detailed statement builder
  const partyStatement = useMemo(() => {
    const rows: StatementRow[] = [];
    let opening = 0;
    let partyName = '';
    const filterByCurrency = activeCurrencySet.size > 0;
    const skipOpening = filterByCurrency || selectedBranchIds.length > 0;
    const matchCur = (code?: string) =>
      !filterByCurrency || activeCurrencySet.has((code || 'YER').trim().toUpperCase());

    if (partyType === 'account') {
      const acc = chartAccounts.find((a) => a.id === selectedPartyId) || null;
      const gl = computeGeneralLedgerStatement({
        account: acc,
        journalEntries: branchScoped.journalEntries,
        fromDate,
        toDate,
        currencyCodes: selectedCurrencies,
      });
      partyName = acc ? `${acc.code} - ${acc.name}` : '';
      opening = gl.periodOpening;
      const mapped: StatementRow[] = gl.rows.map((r) => {
        const je = branchScoped.journalEntries.find((j) => j.entryNo === r.refNo && j.date === r.date);
        const line = je?.lines?.find((l) => `${je.id}_${l.id}` === r.id);
        return {
          id: r.id,
          date: r.date,
          docType: r.docType,
          docId: r.docId,
          refNo: r.refNo,
          currencyCode: line?.currencyCode || je?.currencyCode || 'YER',
          description: r.description,
          debit: r.debit,
          credit: r.credit,
          balance: r.balance,
        };
      });
      const sortedRows =
        sortBy === 'balance_desc'
          ? [...mapped].sort((a, b) => Math.max(b.debit, b.credit) - Math.max(a.debit, a.credit))
          : sortBy === 'balance_asc'
            ? [...mapped].sort((a, b) => Math.max(a.debit, a.credit) - Math.max(b.debit, b.credit))
            : sortBy === 'currency'
              ? [...mapped].sort((a, b) => (a.currencyCode || '').localeCompare(b.currencyCode || ''))
              : mapped;
      return {
        partyName,
        opening,
        rows: sortedRows,
        totalDebit: roundMoney(sortedRows.reduce((s, r) => s + r.debit, 0)),
        totalCredit: roundMoney(sortedRows.reduce((s, r) => s + r.credit, 0)),
        closingBalance: gl.closing,
      };
    }

    if (partyType === 'supplier') {
      const farmer = farmers.find((f) => f.id === selectedPartyId);
      if (farmer) {
        partyName = farmer.name;
        opening = skipOpening ? 0 : roundMoney(Number(farmer.openingBalance) || 0);
        for (const inv of branchScoped.invoices.filter((i) => i.farmerId === farmer.id && i.isPosted && i.status === 'posted')) {
          if (toDate && inv.date > toDate) continue;
          if (!matchCur(inv.currencyCode)) continue;
          const t = calculateInvoiceTotals(inv);
          const rate = Number(inv.exchangeRate) || 1;
          const deb = roundMoney((inv.paidAmount || 0) * rate);
          const cred = roundMoney(t.netPayable * rate);
          if (fromDate && inv.date < fromDate) {
            opening = roundMoney(opening + cred - deb);
            continue;
          }
          rows.push({
            id: `inv_${inv.id}`,
            date: inv.date,
            docType: 'invoice',
            docId: inv.id,
            refNo: inv.refNo,
            currencyCode: inv.currencyCode || 'YER',
            description: `فاتورة مبيعات (${inv.defaultItem}) · إجمالي ${formatNum(t.totalSales)} - عمولة ${formatNum(t.appliedCommission)} - مصاريف ${formatNum(t.totalExpenses)}`,
            debit: deb,
            credit: cred,
            balance: 0,
          });
        }
        for (const ln of branchScoped.loans.filter((l) => l.farmerId === farmer.id && l.isPosted && l.status === 'posted')) {
          if (toDate && ln.date > toDate) continue;
          if (!matchCur(ln.currencyCode)) continue;
          const deb = roundMoney((Number(ln.amount) || 0) * (Number(ln.exchangeRate) || 1));
          if (fromDate && ln.date < fromDate) {
            opening = roundMoney(opening - deb);
            continue;
          }
          rows.push({
            id: `ln_${ln.id}`,
            date: ln.date,
            docType: 'loan',
            refNo: ln.loanNo,
            currencyCode: ln.currencyCode || 'YER',
            description: `قرض ${ln.kind === 'cash' ? 'نقدي' : 'عيني'}: ${ln.reason}`,
            debit: deb,
            credit: 0,
            balance: 0,
          });
        }
        for (const st of branchScoped.settlements.filter((s) => s.farmerId === farmer.id && s.isPosted && s.status === 'posted')) {
          if (toDate && st.date > toDate) continue;
          if (!matchCur(st.currencyCode)) continue;
          if ((st.paidNow || 0) > 0) {
            const deb = roundMoney((Number(st.paidNow) || 0) * (Number(st.exchangeRate) || 1));
            if (fromDate && st.date < fromDate) {
              opening = roundMoney(opening - deb);
              continue;
            }
            rows.push({
              id: `st_${st.id}`,
              date: st.date,
              docType: 'settlement',
              refNo: st.settlementNo,
              currencyCode: st.currencyCode || 'YER',
              description: `صرف تسوية ${st.mode === 'instant' ? 'فورية' : 'دورية'} (${st.invoiceIds.length} فواتير)`,
              debit: deb,
              credit: 0,
              balance: 0,
            });
          }
        }
        for (const v of branchScoped.vouchers.filter((x) => x.partyType === 'supplier' && x.partyId === farmer.id && x.isPosted && x.status === 'posted')) {
          if (toDate && v.date > toDate) continue;
          if (!matchCur(v.currencyCode)) continue;
          const amt = roundMoney((Number(v.amount) || 0) * (Number(v.exchangeRate) || 1));
          const deb = v.type === 'payment' ? amt : 0;
          const cred = v.type === 'receipt' ? amt : 0;
          if (fromDate && v.date < fromDate) {
            opening = roundMoney(opening + cred - deb);
            continue;
          }
          rows.push({
            id: `v_${v.id}`,
            date: v.date,
            docType: 'voucher',
            refNo: v.voucherNo,
            currencyCode: v.currencyCode || 'YER',
            description: `${v.type === 'payment' ? 'سند صرف' : 'سند قبض'}: ${v.notes}`,
            debit: deb,
            credit: cred,
            balance: 0,
          });
        }
        for (const pi of branchScoped.purchaseInvoices.filter((p) => p.supplierId === farmer.id && p.isPosted && p.status === 'posted')) {
          if (toDate && pi.date > toDate) continue;
          if (!matchCur(pi.currencyCode)) continue;
          const rate = Number(pi.exchangeRate) || 1;
          const net = roundMoney((Number(pi.netTotal) || 0) * rate);
          const paidCash =
            pi.paymentType === 'نقد'
              ? net
              : pi.paymentType === 'مختلط'
                ? roundMoney(Math.min(Number(pi.netTotal) || 0, Number(pi.paidAmount) || 0) * rate)
                : 0;
          if (fromDate && pi.date < fromDate) {
            opening = roundMoney(opening + net - paidCash);
            continue;
          }
          rows.push({
            id: `pi_${pi.id}`,
            date: pi.date,
            docType: 'invoice',
            refNo: pi.invoiceNo,
            currencyCode: pi.currencyCode || 'YER',
            description: `فاتورة مشتريات تجارية #${pi.invoiceNo} (فاتورة مورد: ${pi.supplierInvoiceNo || '-'}) · ${pi.paymentType}`,
            debit: paidCash,
            credit: net,
            balance: 0,
          });
        }
        for (const pr of branchScoped.purchaseReturns.filter((r) => r.supplierId === farmer.id && r.isPosted && r.status === 'posted')) {
          if (toDate && pr.date > toDate) continue;
          if (!matchCur(pr.currencyCode)) continue;
          const rate = Number(pr.exchangeRate) || 1;
          const deb = roundMoney((Number(pr.netTotal) || 0) * rate);
          const cred = pr.settlementMode === 'cash_refund' ? deb : 0;
          if (fromDate && pr.date < fromDate) {
            opening = roundMoney(opening + cred - deb);
            continue;
          }
          rows.push({
            id: `pr_${pr.id}`,
            date: pr.date,
            docType: 'invoice',
            refNo: pr.returnNo,
            currencyCode: pr.currencyCode || 'YER',
            description: `مرتجع مشتريات تجارية #${pr.returnNo} (${pr.settlementMode === 'cash_refund' ? 'استرداد نقدي' : 'خصم من الذمم'})`,
            debit: deb,
            credit: cred,
            balance: 0,
          });
        }
        for (const sn of branchScoped.supplierNotes.filter((n) => n.supplierId === farmer.id && n.isPosted && n.status === 'posted')) {
          if (toDate && sn.date > toDate) continue;
          if (!matchCur(sn.currencyCode)) continue;
          const rate = Number(sn.exchangeRate) || 1;
          const amt = roundMoney((Number(sn.amount) || 0) * rate);
          const deb = sn.noteType === 'debit' ? amt : 0;
          const cred = sn.noteType === 'credit' ? amt : 0;
          if (fromDate && sn.date < fromDate) {
            opening = roundMoney(opening + cred - deb);
            continue;
          }
          rows.push({
            id: `sn_${sn.id}`,
            date: sn.date,
            docType: 'journal',
            refNo: sn.noteNo,
            currencyCode: sn.currencyCode || 'YER',
            description: `${sn.noteType === 'debit' ? 'إشعار مدين على المورد' : 'إشعار دائن للمورد'}: ${sn.reason}`,
            debit: deb,
            credit: cred,
            balance: 0,
          });
        }
        for (const oc of branchScoped.ownershipConversions.filter((c) => c.farmerId === farmer.id && c.isPosted && c.status === 'posted')) {
          if (toDate && oc.date > toDate) continue;
          if (!matchCur(oc.currencyCode)) continue;
          const rate = Number(oc.exchangeRate) || 1;
          const cred = roundMoney((Number(oc.totalAmount) || 0) * rate);
          const deb = oc.paymentMode === 'cash' ? cred : 0;
          if (fromDate && oc.date < fromDate) {
            opening = roundMoney(opening + cred - deb);
            continue;
          }
          rows.push({
            id: `oc_${oc.id}`,
            date: oc.date,
            docType: 'journal',
            refNo: oc.conversionNo,
            currencyCode: oc.currencyCode || 'YER',
            description: `تحويل ملكية أمانة إلى مخزون الوكالة (${oc.itemName} · ${formatNum(oc.qty)} ${oc.unit})`,
            debit: deb,
            credit: cred,
            balance: 0,
          });
        }
      }
    } else if (partyType === 'customer') {
      const cust = creditBuyers.find((c) => c.id === selectedPartyId);
      if (cust) {
        partyName = cust.sourceType === 'supplier' ? `${cust.name} (مورد عميل)` : cust.name;
        opening = skipOpening ? 0 : roundMoney(Number(cust.openingBalance) || 0);
        for (const inv of branchScoped.invoices.filter((i) => i.isPosted && i.status === 'posted')) {
          if (toDate && inv.date > toDate) continue;
          for (const cl of inv.creditLines.filter((l) => l.customerId === cust.id)) {
            const lineCur = cl.currencyCode || inv.currencyCode || 'YER';
            if (!matchCur(lineCur)) continue;
            const val = roundMoney((Number(cl.qty) * Number(cl.price) + (Number(cl.fees) || 0)) * (Number(cl.exchangeRate) || Number(inv.exchangeRate) || 1));
            if (fromDate && inv.date < fromDate) {
              opening = roundMoney(opening + val);
              continue;
            }
            rows.push({
              id: `cl_${cl.id}`,
              date: inv.date,
              docType: 'invoice',
              docId: inv.id,
              refNo: inv.refNo,
              currencyCode: lineCur,
              description: `شراء آجل ${cl.item} (${cl.qty} × ${formatNum(cl.price)}) - فاتورة ${inv.refNo}`,
              debit: val,
              credit: 0,
              balance: 0,
            });
          }
        }
        for (const v of branchScoped.vouchers.filter((x) => x.partyType === 'customer' && x.partyId === cust.id && x.isPosted && x.status === 'posted')) {
          if (toDate && v.date > toDate) continue;
          if (!matchCur(v.currencyCode)) continue;
          const amt = roundMoney((Number(v.amount) || 0) * (Number(v.exchangeRate) || 1));
          const deb = v.type === 'payment' ? amt : 0;
          const cred = v.type === 'receipt' ? amt : 0;
          if (fromDate && v.date < fromDate) {
            opening = roundMoney(opening + deb - cred);
            continue;
          }
          rows.push({
            id: `v_${v.id}`,
            date: v.date,
            docType: 'voucher',
            refNo: v.voucherNo,
            currencyCode: v.currencyCode || 'YER',
            description: `${v.type === 'receipt' ? 'سند قبض تحصيل' : 'سند صرف'}: ${v.notes}`,
            debit: deb,
            credit: cred,
            balance: 0,
          });
        }
        for (const csi of branchScoped.commercialSalesInvoices.filter((s) => s.customerId === cust.id && s.isPosted && s.status === 'posted')) {
          if (toDate && csi.date > toDate) continue;
          if (!matchCur(csi.currencyCode)) continue;
          const rate = Number(csi.exchangeRate) || 1;
          const deb = roundMoney((Number(csi.netTotal) || 0) * rate);
          const cred =
            csi.paymentType === 'نقد'
              ? deb
              : csi.paymentType === 'مختلط'
                ? roundMoney(Math.min(Number(csi.netTotal) || 0, Number(csi.paidAmount) || 0) * rate)
                : 0;
          if (fromDate && csi.date < fromDate) {
            opening = roundMoney(opening + deb - cred);
            continue;
          }
          rows.push({
            id: `csi_${csi.id}`,
            date: csi.date,
            docType: 'invoice',
            refNo: csi.invoiceNo,
            currencyCode: csi.currencyCode || 'YER',
            description: `فاتورة مبيعات تجارية #${csi.invoiceNo} · ${csi.paymentType} (${csi.warehouseName})`,
            debit: deb,
            credit: cred,
            balance: 0,
          });
        }
        for (const sr of branchScoped.salesReturns.filter((r) => r.customerId === cust.id && r.isPosted && r.status === 'posted')) {
          if (toDate && sr.date > toDate) continue;
          if (!matchCur(sr.currencyCode)) continue;
          const rate = Number(sr.exchangeRate) || 1;
          const cred = roundMoney((Number(sr.netTotal) || 0) * rate);
          const deb = sr.refundMode === 'cash_refund' ? cred : 0;
          if (fromDate && sr.date < fromDate) {
            opening = roundMoney(opening + deb - cred);
            continue;
          }
          rows.push({
            id: `sr_${sr.id}`,
            date: sr.date,
            docType: 'invoice',
            refNo: sr.returnNo,
            currencyCode: sr.currencyCode || 'YER',
            description: `مرتجع مبيعات تجارية #${sr.returnNo} (${sr.refundMode === 'cash_refund' ? 'رد نقدي' : 'تخفيض المديونية'})`,
            debit: deb,
            credit: cred,
            balance: 0,
          });
        }
      }
    } else {
      const brk = brokers.find((b) => b.id === selectedPartyId);
      if (brk) {
        partyName = brk.name;
        opening = skipOpening ? 0 : roundMoney(Number(brk.openingBalance) || 0);
        for (const inv of branchScoped.invoices.filter((i) => i.isPosted && i.status === 'posted')) {
          if (toDate && inv.date > toDate) continue;
          const invRate = Number(inv.exchangeRate) || 1;
          for (const line of inv.cashLines || []) {
            if (line.brokerName === brk.name) {
              const lineCur = line.currencyCode || inv.currencyCode || 'YER';
              if (!matchCur(lineCur)) continue;
              const lineRate = Number(line.exchangeRate) || invRate;
              const val = roundMoney((Number(line.qty) || 0) * (Number(line.price) || 0) * lineRate);
              if (val > 0) {
                if (fromDate && inv.date < fromDate) {
                  opening = roundMoney(opening + val);
                  continue;
                }
                rows.push({
                  id: `brk_cash_${inv.id}_${line.id}`,
                  date: inv.date,
                  docType: 'invoice',
                  docId: inv.id,
                  refNo: inv.refNo,
                  currencyCode: lineCur,
                  description: `مبيعات نقدية بعهدة الدلال: ${line.item} (${formatNum(line.qty)} × ${formatNum(line.price)}) - فاتورة ${inv.refNo}`,
                  debit: val,
                  credit: 0,
                  balance: 0,
                });
              }
            }
          }
          if (inv.brokerName === brk.name && matchCur(inv.currencyCode)) {
            const disc = roundMoney((Number(inv.discounts) || 0) * invRate);
            if (disc > 0) {
              if (fromDate && inv.date < fromDate) {
                opening = roundMoney(opening - disc);
              } else {
                rows.push({
                  id: `brk_disc_${inv.id}`,
                  date: inv.date,
                  docType: 'invoice',
                  docId: inv.id,
                  refNo: inv.refNo,
                  currencyCode: inv.currencyCode || 'YER',
                  description: `خصميات فاتورة #${inv.refNo}`,
                  debit: 0,
                  credit: disc,
                  balance: 0,
                });
              }
            }
            const paid = roundMoney((Number(inv.paidAmount) || 0) * invRate);
            if (paid > 0) {
              if (fromDate && inv.date < fromDate) {
                opening = roundMoney(opening - paid);
              } else {
                rows.push({
                  id: `brk_paid_${inv.id}`,
                  date: inv.date,
                  docType: 'invoice',
                  docId: inv.id,
                  refNo: inv.refNo,
                  currencyCode: inv.currencyCode || 'YER',
                  description: `مسحوبات / مبلغ مسلم للمزارع فاتورة #${inv.refNo}`,
                  debit: 0,
                  credit: paid,
                  balance: 0,
                });
              }
            }
            let invFees = 0;
            for (const cLine of inv.creditLines || []) {
              const lineRate = Number(cLine.exchangeRate) || invRate;
              invFees += (Number(cLine.fees) || 0) * lineRate;
            }
            invFees = roundMoney(invFees);
            if (invFees > 0) {
              if (fromDate && inv.date < fromDate) {
                opening = roundMoney(opening - invFees);
              } else {
                rows.push({
                  id: `brk_fees_${inv.id}`,
                  date: inv.date,
                  docType: 'invoice',
                  docId: inv.id,
                  refNo: inv.refNo,
                  currencyCode: inv.currencyCode || 'YER',
                  description: `رسوم مبيعات آجلة فاتورة #${inv.refNo}`,
                  debit: 0,
                  credit: invFees,
                  balance: 0,
                });
              }
            }
          }
        }
        for (const v of branchScoped.vouchers.filter((x) => x.partyType === 'broker' && (x.partyId === brk.id || x.partyName === brk.name) && x.isPosted && x.status === 'posted')) {
          if (toDate && v.date > toDate) continue;
          if (!matchCur(v.currencyCode)) continue;
          const amt = roundMoney((Number(v.amount) || 0) * (Number(v.exchangeRate) || 1));
          const deb = v.type === 'payment' ? amt : 0;
          const cred = v.type === 'receipt' ? amt : 0;
          if (fromDate && v.date < fromDate) {
            opening = roundMoney(opening + deb - cred);
            continue;
          }
          rows.push({
            id: `v_${v.id}`,
            date: v.date,
            docType: 'voucher',
            refNo: v.voucherNo,
            currencyCode: v.currencyCode || 'YER',
            description: `${v.type === 'payment' ? 'سند صرف / عهدة' : 'سند قبض توريد'}: ${v.notes}`,
            debit: deb,
            credit: cred,
            balance: 0,
          });
        }
      }
    }

    rows.sort((a, b) => a.date.localeCompare(b.date));
    let running = opening;
    const isCreditNature = partyType === 'supplier';
    const computed = rows.map((r) => {
      running = isCreditNature
        ? roundMoney(running + r.credit - r.debit)
        : roundMoney(running + r.debit - r.credit);
      return { ...r, balance: running };
    });

    const displayRows =
      sortBy === 'balance_desc'
        ? [...computed].sort((a, b) => Math.max(b.debit, b.credit) - Math.max(a.debit, a.credit))
        : sortBy === 'balance_asc'
          ? [...computed].sort((a, b) => Math.max(a.debit, a.credit) - Math.max(b.debit, b.credit))
          : sortBy === 'currency'
            ? [...computed].sort((a, b) => (a.currencyCode || '').localeCompare(b.currencyCode || ''))
            : computed;

    return {
      partyName,
      opening,
      rows: displayRows,
      totalDebit: roundMoney(computed.reduce((s, r) => s + r.debit, 0)),
      totalCredit: roundMoney(computed.reduce((s, r) => s + r.credit, 0)),
      closingBalance: running,
    };
  }, [partyType, selectedPartyId, farmers, creditBuyers, brokers, chartAccounts, branchScoped, selectedBranchIds.length, fromDate, toDate, activeCurrencySet, selectedCurrencies, sortBy]);

  const customerCreditInfo = useMemo(() => {
    if (partyType !== 'customer' || !selectedPartyId) return null;
    const cust = creditBuyers.find((c) => c.id === selectedPartyId);
    if (!cust || cust.sourceType !== 'customer') return null;
    const grp = customerGroups.find((g) => g.id === cust.groupId);
    const limit = Number(cust.creditLimit) || Number(grp?.defaultCreditLimit) || 0;
    if (limit <= 0) return null;
    let totalBal = Number(cust.openingBalance) || 0;
    for (const inv of branchScoped.invoices.filter((i) => i.isPosted && i.status === 'posted')) {
      for (const cl of inv.creditLines.filter((l) => l.customerId === cust.id)) {
        totalBal += (Number(cl.qty) * Number(cl.price) + (Number(cl.fees) || 0)) * (cl.exchangeRate || inv.exchangeRate || 1);
      }
    }
    for (const csi of branchScoped.commercialSalesInvoices.filter((s) => s.customerId === cust.id && s.isPosted && s.status === 'posted')) {
      const rate = Number(csi.exchangeRate) || 1;
      const net = Number(csi.netTotal) || 0;
      const paidCash =
        csi.paymentType === 'نقد'
          ? net
          : csi.paymentType === 'مختلط'
            ? Math.min(net, Number(csi.paidAmount) || 0)
            : 0;
      totalBal += Math.max(0, net - paidCash) * rate;
    }
    for (const sr of branchScoped.salesReturns.filter((r) => r.customerId === cust.id && r.isPosted && r.status === 'posted')) {
      if (sr.refundMode === 'reduce_ar') {
        totalBal -= (Number(sr.netTotal) || 0) * (Number(sr.exchangeRate) || 1);
      }
    }
    for (const v of branchScoped.vouchers.filter((x) => x.partyType === 'customer' && x.partyId === cust.id && x.isPosted && x.status === 'posted')) {
      const amt = (Number(v.amount) || 0) * (Number(v.exchangeRate) || 1);
      totalBal += v.type === 'payment' ? amt : -amt;
    }
    totalBal = roundMoney(totalBal);
    return {
      limit,
      currentTotalBalance: totalBal,
      remainingLimit: roundMoney(limit - totalBal),
      exceeded: totalBal > limit,
    };
  }, [partyType, selectedPartyId, creditBuyers, customerGroups, branchScoped]);

  // 2. General Ledger for selected account
  const glStatement = useMemo(() => {
    const acc = chartAccounts.find((a) => a.id === selectedGlAccountId) || null;
    return computeGeneralLedgerStatement({
      account: acc,
      journalEntries: branchScoped.journalEntries,
      fromDate,
      toDate,
      currencyCodes: selectedCurrencies,
    });
  }, [chartAccounts, selectedGlAccountId, branchScoped.journalEntries, fromDate, toDate, selectedCurrencies]);

  const sortedPartyRows = useMemo(
    () =>
      sortTableRows(partyStatement.rows, tableSort, {
        date: (r) => r.date,
        refNo: (r) => r.refNo,
        description: (r) => r.description,
        debit: (r) => r.debit,
        credit: (r) => r.credit,
        balance: (r) => r.balance,
      }),
    [partyStatement.rows, tableSort]
  );

  const sortedGlRows = useMemo(
    () =>
      sortTableRows(glStatement.rows, tableSort, {
        date: (r) => r.date,
        refNo: (r) => r.refNo,
        description: (r) => r.description,
        debit: (r) => r.debit,
        credit: (r) => r.credit,
        balance: (r) => r.balance,
      }),
    [glStatement.rows, tableSort]
  );

  const partyPagination = usePagination(sortedPartyRows, 25);
  const glPagination = usePagination(sortedGlRows, 25);

  // 3. Trial Balance & Financial Statements from branch-filtered posted journals
  const trialBalance = useMemo(() => {
    const accountGroupScope =
      subTab === 'trial-balance' || subTab === 'income-statement' || subTab === 'balance-sheet'
        ? selectedGroupIds.filter((gid) => accountGroups.some((ag) => ag.id === gid))
        : [];
    const base = computeTrialBalance({
      chartAccounts,
      journalEntries: branchScoped.journalEntries,
      fromDate,
      toDate,
      currencyCodes: selectedCurrencies,
      accountGroupIds: accountGroupScope,
    });
    const preset =
      sortBy === 'balance_desc'
        ? [...base].sort((a, b) => Math.max(b.endingDebit, b.endingCredit) - Math.max(a.endingDebit, a.endingCredit))
        : sortBy === 'balance_asc'
          ? [...base].sort((a, b) => Math.max(a.endingDebit, a.endingCredit) - Math.max(b.endingDebit, b.endingCredit))
          : sortBy === 'currency'
            ? [...base].sort((a, b) => a.acc.category.localeCompare(b.acc.category) || a.acc.code.localeCompare(b.acc.code))
            : base;
    return sortTableRows(preset, tableSort, {
      code: (r) => r.acc.code,
      name: (r) => r.acc.name,
      debitPeriod: (r) => r.debitPeriod,
      creditPeriod: (r) => r.creditPeriod,
      endingDebit: (r) => r.endingDebit,
      endingCredit: (r) => r.endingCredit,
    });
  }, [chartAccounts, accountGroups, branchScoped.journalEntries, fromDate, toDate, selectedCurrencies, selectedGroupIds, subTab, sortBy, tableSort]);

  const incomeStatement = useMemo(() => {
    const revenues = trialBalance.filter((r) => r.acc.category === 'إيرادات');
    const expenses = trialBalance.filter((r) => r.acc.category === 'مصروفات');
    const totalRev = roundMoney(revenues.reduce((s, r) => s + r.endingCredit - r.endingDebit, 0));
    const totalExp = roundMoney(expenses.reduce((s, r) => s + r.endingDebit - r.endingCredit, 0));
    return { revenues, expenses, totalRev, totalExp, netIncome: roundMoney(totalRev - totalExp) };
  }, [trialBalance]);

  const balanceSheet = useMemo(() => {
    const assets = trialBalance.filter((r) => r.acc.category === 'أصول');
    const liabilities = trialBalance.filter((r) => r.acc.category === 'التزامات');
    const equity = trialBalance.filter((r) => r.acc.category === 'حقوق ملكية');
    const totalAssets = roundMoney(assets.reduce((s, r) => s + r.endingDebit - r.endingCredit, 0));
    const totalLiabilities = roundMoney(liabilities.reduce((s, r) => s + r.endingCredit - r.endingDebit, 0));
    const totalEquity = roundMoney(equity.reduce((s, r) => s + r.endingCredit - r.endingDebit, 0) + incomeStatement.netIncome);
    return { assets, liabilities, equity, totalAssets, totalLiabilities, totalEquity };
  }, [trialBalance, incomeStatement]);

  const handleOpenStatementPage = (partyId: string) => {
    setSelectedPartyId(partyId);
    setPageView('statement');
    setTableSort(null);
  };

  const handleExportCsv = () => {
    if (!canExport) {
      notify('error', 'ليس لديك صلاحية تصدير التقارير');
      return;
    }
    if (subTab === 'party' && pageView === 'balances') {
      exportToCsv(
        `أرصدة_الحسابات_${partyType}.csv`,
        ['الكود', 'الاسم / الحساب', 'المجموعة / التصنيف', 'العملات', 'مدين', 'دائن', 'الرصيد الحالي'],
        balancesRows.map((r) => [r.code, r.name, r.groupName, r.currencyLabel, r.debit, r.credit, r.balance])
      );
    } else if (subTab === 'party') {
      exportToCsv(
        `كشف_حساب_${partyStatement.partyName || 'طرف'}.csv`,
        ['التاريخ', 'المرجع', 'البيان', 'مدين', 'دائن', 'الرصيد'],
        partyStatement.rows.map((r) => [formatDateSlash(r.date), r.refNo, r.description, r.debit, r.credit, r.balance])
      );
    } else if (subTab === 'general-ledger') {
      exportToCsv(
        `دفتر_الأستاذ_${glStatement.acc?.code || 'حساب'}.csv`,
        ['التاريخ', 'رقم القيد', 'البيان', 'مدين', 'دائن', 'الرصيد'],
        glStatement.rows.map((r) => [formatDateSlash(r.date), r.refNo, r.description, r.debit, r.credit, r.balance])
      );
    } else if (subTab === 'trial-balance') {
      exportToCsv(
        'ميزان_المراجعة.csv',
        ['رقم الحساب', 'اسم الحساب', 'حركة مدين', 'حركة دائن', 'رصيد ختامي مدين', 'رصيد ختامي دائن'],
        trialBalance.map((r) => [r.acc.code, r.acc.name, r.debitPeriod, r.creditPeriod, r.endingDebit, r.endingCredit])
      );
    } else if (subTab === 'income-statement') {
      exportToCsv(
        'قائمة_الدخل.csv',
        ['التصنيف', 'رقم الحساب', 'اسم الحساب', 'المبلغ'],
        [
          ...incomeStatement.revenues.map((r) => ['إيرادات', r.acc.code, r.acc.name, r.endingCredit - r.endingDebit]),
          ...incomeStatement.expenses.map((r) => ['مصروفات', r.acc.code, r.acc.name, r.endingDebit - r.endingCredit]),
          ['صافي الربح / الخسارة', '', '', incomeStatement.netIncome],
        ]
      );
    } else if (subTab === 'balance-sheet') {
      exportToCsv(
        'الميزانية_العمومية.csv',
        ['القسم', 'رقم الحساب', 'اسم الحساب', 'الرصيد'],
        [
          ...balanceSheet.assets.map((r) => ['الأصول', r.acc.code, r.acc.name, r.endingDebit - r.endingCredit]),
          ...balanceSheet.liabilities.map((r) => ['الالتزامات', r.acc.code, r.acc.name, r.endingCredit - r.endingDebit]),
          ...balanceSheet.equity.map((r) => ['حقوق الملكية', r.acc.code, r.acc.name, r.endingCredit - r.endingDebit]),
          ['حقوق الملكية', '', 'صافي أرباح الفترة', incomeStatement.netIncome],
        ]
      );
    }
    notify('success', 'تم تصدير التقرير بصيغة CSV');
  };

  useShortcutAction((action) => {
    const tabs: LedgerTab[] = ['party', 'general-ledger', 'trial-balance', 'income-statement', 'balance-sheet'];
    if (action === 'action:export' && canExport) handleExportCsv();
    if (action === 'action:print' && canPrint) window.print();
    if (action === 'tab:next') {
      setSubTab(tabs[(tabs.indexOf(subTab) + 1) % tabs.length]);
      setTableSort(null);
    }
    if (action === 'tab:prev') {
      setSubTab(tabs[(tabs.indexOf(subTab) + tabs.length - 1) % tabs.length]);
      setTableSort(null);
    }
  });

  const partyKindLabel =
    partyType === 'supplier'
      ? 'الموردون والمزارعون'
      : partyType === 'customer'
        ? 'العملاء وتجار الآجل'
        : partyType === 'broker'
          ? 'الدلالون والموظفون'
          : 'حسابات الدليل المحاسبي';

  return (
    <div className="space-y-4 w-full">
      {/* Sub-navigation & Filters */}
      <div className="bg-paper border border-slate-200 dark:border-[#263934] rounded-xl p-4 space-y-3 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-[#192723] p-1 rounded-lg">
            {(
              [
                ['party', pageView === 'balances' ? 'أرصدة الحسابات' : 'كشف حساب تفصيلي'],
                ['general-ledger', 'الأستاذ العام'],
                ['trial-balance', 'ميزان المراجعة'],
                ['income-statement', 'قائمة الدخل'],
                ['balance-sheet', 'الميزانية العمومية'],
              ] as [LedgerTab, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setSubTab(id);
                  if (id === 'party' && subTab !== 'party') {
                    setPageView('balances');
                  }
                  setTableSort(null);
                }}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition whitespace-nowrap cursor-pointer ${
                  subTab === id ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs' : 'text-slate-600 dark:text-[#a8bcb4] hover:text-slate-900 dark:hover:text-[#e6ede9]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {subTab === 'party' && pageView === 'statement' && (
              <button
                type="button"
                onClick={() => {
                  setPageView('balances');
                  setTableSort(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-teal-50 dark:bg-emerald-950/50 border border-teal-300 dark:border-emerald-700/60 text-teal-800 dark:text-emerald-300 rounded-lg text-xs font-semibold hover:bg-teal-100 dark:hover:bg-emerald-900/50 cursor-pointer whitespace-nowrap"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                رجوع إلى الأرصدة
              </button>
            )}
            {canGoBack && subTab === 'party' && pageView === 'statement' && (
              <button
                type="button"
                onClick={goBack}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg text-xs hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer whitespace-nowrap"
              >
                <BookOpen className="w-3.5 h-3.5" />
                {backTargetLabel ? `رجوع إلى ${backTargetLabel}` : 'رجوع للنافذة السابقة'}
              </button>
            )}
            <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg px-2.5 py-1.5 text-xs tabular-nums" />
            <span className="text-xs text-slate-400 dark:text-[#738a82]">إلى</span>
            <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="bg-paper border border-slate-300 dark:border-[#324942] text-slate-900 dark:text-[#e6ede9] rounded-lg px-2.5 py-1.5 text-xs tabular-nums" />
            {canExport && (
              <button type="button" onClick={handleExportCsv} className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 dark:border-[#324942] text-slate-700 dark:text-[#c7d5cf] rounded-lg text-xs hover:bg-slate-50 dark:hover:bg-[#192723] cursor-pointer whitespace-nowrap">
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
            )}
            {canPrint && (
              <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 dark:bg-teal-700 text-white rounded-lg text-xs hover:bg-slate-800 dark:hover:bg-teal-600 cursor-pointer whitespace-nowrap">
                <Printer className="w-3.5 h-3.5" />
                طباعة
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-[#22342f]">
          {permittedBranches.length > 0 && (
            <div className="w-52">
              <MultiSelectDropdown
                values={selectedBranchIds}
                onChange={setSelectedBranchIds}
                allLabel="جميع الفروع المصرح بها"
                searchPlaceholder="بحث الفرع..."
                ariaLabel="تصفية بأكثر من فرع"
                options={permittedBranches.map((b) => ({
                  value: b.id,
                  label: `${b.code} - ${b.name}`,
                }))}
              />
            </div>
          )}
          <div className="w-48">
            <MultiSelectDropdown
              values={selectedCurrencies}
              onChange={setSelectedCurrencies}
              allLabel="جميع العملات"
              searchPlaceholder="بحث العملة..."
              ariaLabel="تصفية بالعملة"
              options={currencies.map((c) => ({
                value: c.code,
                label: `${c.code} - ${c.name}`,
                subLabel: c.symbol,
              }))}
            />
          </div>
          {(subTab !== 'party' || partyType !== 'broker') && (
            <div className="w-52">
              <MultiSelectDropdown
                values={selectedGroupIds}
                onChange={setSelectedGroupIds}
                allLabel="جميع المجموعات"
                searchPlaceholder="بحث المجموعة..."
                ariaLabel="تصفية بالمجموعة"
                options={
                  subTab === 'party' && partyType === 'supplier'
                    ? supplierGroups.map((g) => ({ value: g.id, label: `${g.code} - ${g.name}` }))
                    : subTab === 'party' && partyType === 'customer'
                      ? customerGroups.map((g) => ({ value: g.id, label: `${g.code} - ${g.name}` }))
                      : accountGroups.map((g) => ({ value: g.id, label: `${g.code} - ${g.name}`, subLabel: g.category }))
                }
              />
            </div>
          )}
          <div className="w-48">
            <SearchableSelect
              value={sortBy}
              onChange={(val) => setSortBy(val as LedgerSortBy)}
              ariaLabel="الفرز"
              options={[
                { value: 'default', label: 'الترتيب الافتراضي' },
                { value: 'balance_desc', label: 'الفرز بالمجموع (الأعلى أولاً)' },
                { value: 'balance_asc', label: 'الفرز بالمجموع (الأقل أولاً)' },
                { value: 'currency', label: 'الفرز حسب العملة' },
              ]}
            />
          </div>
        </div>

        {/* Party Type & Balances Filter Bar */}
        {subTab === 'party' && pageView === 'balances' && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-[#22342f]">
            <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-[#192723] p-1 rounded-lg">
              {(
                [
                  ['supplier', 'الموردون والمزارعون'],
                  ['customer', 'العملاء وتجار الآجل'],
                  ['broker', 'الدلالون والموظفون'],
                  ['account', 'الحسابات العامة'],
                ] as [PartyKind, string][]
              ).map(([kind, label]) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => {
                    setPartyType(kind);
                    setSelectedGroupIds([]);
                    setTableSort(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap ${
                    partyType === kind
                      ? 'bg-paper text-teal-800 dark:text-emerald-300 shadow-xs'
                      : 'text-slate-600 dark:text-[#a8bcb4]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3 flex-1 justify-end">
              <div className="relative min-w-[200px] max-w-xs flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={balanceSearch}
                  onChange={(e) => setBalanceSearch(e.target.value)}
                  placeholder="بحث بالكود أو الاسم أو الجوال..."
                  className="w-full pr-8 pl-2.5 py-1.5 text-xs border border-slate-300 dark:border-[#324942] rounded-lg bg-paper"
                />
              </div>
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-[#c7d5cf] cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={hideZeroBalances}
                  onChange={(e) => setHideZeroBalances(e.target.checked)}
                  className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                إخفاء الأرصدة الصفرية
              </label>
            </div>
          </div>
        )}

        {/* Party Selector Bar (in Detailed Statement Page View) */}
        {subTab === 'party' && pageView === 'statement' && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-[#22342f]">
            <div className="flex flex-wrap items-center gap-3">
              <div className="w-52">
                <SearchableSelect
                  value={partyType}
                  onChange={(val) => {
                    setPartyType(val as PartyKind);
                    setSelectedGroupIds([]);
                  }}
                  ariaLabel="تصنيف الحساب"
                  options={[
                    { value: 'supplier', label: 'مزارع / مورد' },
                    { value: 'customer', label: 'عميل / تاجر آجل' },
                    { value: 'broker', label: 'دلال / موظف' },
                    { value: 'account', label: 'حساب عام (الدليل المحاسبي)' },
                  ]}
                />
              </div>
              <div className="min-w-[260px] flex-1 max-w-md">
                <SearchableSelect
                  value={selectedPartyId}
                  onChange={(val) => setSelectedPartyId(val)}
                  ariaLabel="اختيار الحساب أو الطرف"
                  placeholder="اختر..."
                  options={
                    partyType === 'supplier'
                      ? filteredFarmers.map((f) => ({ value: f.id, label: `${f.code} - ${f.name}`, keywords: f.phone }))
                      : partyType === 'customer'
                        ? filteredCustomers.map((c) => ({
                            value: c.id,
                            label: `${c.code} - ${c.name}${c.sourceType === 'supplier' ? ' (مورد عميل)' : ''}`,
                            keywords: c.phone,
                          }))
                        : partyType === 'broker'
                          ? brokers.map((b) => ({ value: b.id, label: `${b.code} - ${b.name}`, subLabel: b.role }))
                          : filteredGeneralAccounts.map((a) => ({
                              value: a.id,
                              label: `${a.code} - ${a.name}`,
                              subLabel: `${a.category} · ${a.nature}`,
                            }))
                  }
                />
              </div>
            </div>
            {selectedPartyId && canCreateVoucher && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    openVoucherForParty({
                      type: partyType === 'customer' ? 'receipt' : 'payment',
                      partyType,
                      partyId: selectedPartyId,
                      partyName: partyStatement.partyName,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-teal-700 text-white text-xs font-medium rounded-lg hover:bg-teal-800 cursor-pointer whitespace-nowrap"
                >
                  <Wallet className="w-3.5 h-3.5" />
                  {partyType === 'customer'
                    ? 'إنشاء سند قبض من العميل'
                    : partyType === 'account'
                      ? 'إنشاء سند على الحساب'
                      : 'إنشاء سند صرف للطرف'}
                </button>
              </div>
            )}
          </div>
        )}

        {subTab === 'general-ledger' && (
          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 dark:border-[#22342f]">
            <label className="text-xs font-medium text-slate-600 dark:text-[#a8bcb4]">الحساب:</label>
            <div className="min-w-[300px] flex-1 max-w-md">
              <SearchableSelect
                value={selectedGlAccountId}
                onChange={(val) => setSelectedGlAccountId(val)}
                ariaLabel="اختيار الحساب العام"
                options={filteredGeneralAccounts.map((a) => ({
                  value: a.id,
                  label: `${a.code} - ${a.name}`,
                  subLabel: `${a.category} · ${a.nature}`,
                }))}
              />
            </div>
          </div>
        )}
      </div>

      {/* Printable Report Content */}
      <div className="bg-paper border border-slate-200 dark:border-[#263934] print:bg-white print:text-slate-900 print:border-none rounded-xl p-5 space-y-4">
        <ReportLetterhead
          title={
            subTab === 'party' && pageView === 'balances'
              ? `كشف أرصدة: ${partyKindLabel}`
              : subTab === 'party'
                ? `كشف حساب تفصيلي: ${partyStatement.partyName}`
                : subTab === 'general-ledger'
                  ? `دفتر الأستاذ العام: ${glStatement.acc?.code || ''} - ${glStatement.acc?.name || ''}`
                  : subTab === 'trial-balance'
                    ? 'ميزان المراجعة بالأرصدة والحركات'
                    : subTab === 'income-statement'
                      ? 'قائمة الدخل (الأرباح والخسائر)'
                      : 'قائمة المركز المالي (الميزانية العمومية)'
          }
          subtitle={`الفترة من ${formatDateSlash(fromDate)} إلى ${formatDateSlash(toDate)}`}
          themeAware
        />

        {/* PARTY BALANCES-ONLY DEFAULT VIEW (Req #13) */}
        {subTab === 'party' && pageView === 'balances' && (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 tabular-nums no-print">
              <div className="p-3 bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg">
                <div className="text-xs text-slate-500 dark:text-[#8fa59d]">عدد الحسابات</div>
                <div className="text-base font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">{formatNum(balancesRows.length)}</div>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg">
                <div className="text-xs text-slate-500 dark:text-[#8fa59d]">إجمالي مدين</div>
                <div className="text-base font-bold text-rose-700 dark:text-rose-400 mt-0.5">{formatNum(balancesTotals.debit)}</div>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg">
                <div className="text-xs text-slate-500 dark:text-[#8fa59d]">إجمالي دائن</div>
                <div className="text-base font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">{formatNum(balancesTotals.credit)}</div>
              </div>
              <div className="p-3 bg-teal-50 dark:bg-emerald-950/50 border border-teal-200 dark:border-emerald-800/60 rounded-lg">
                <div className="text-xs text-teal-700 dark:text-emerald-400">صافي الأرصدة</div>
                <div className="text-base font-bold text-teal-900 dark:text-emerald-200 mt-0.5">{formatNum(balancesTotals.balance)}</div>
              </div>
            </div>

            <p className="text-[11px] text-slate-500 dark:text-[#8fa59d] no-print">
              انقر على أي سطر في جدول الأرصدة لفتح كشف الحساب التفصيلي في صفحة مستقلة.
            </p>

            <div className="overflow-x-auto no-print">
              <table className="w-full text-xs border-collapse border border-slate-200 dark:border-[#263934] tabular-nums">
                <thead className="bg-slate-50 dark:bg-[#192723] text-slate-700 dark:text-[#c7d5cf]">
                  <tr>
                    <SortableTh label="الكود" sortKey="code" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} className="border border-slate-200 dark:border-[#263934] px-3 py-2.5 text-right" />
                    <SortableTh label="الحساب / الاسم" sortKey="name" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} className="border border-slate-200 dark:border-[#263934] px-3 py-2.5 text-right" />
                    <SortableTh label="المجموعة / التصنيف" sortKey="groupName" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} className="border border-slate-200 dark:border-[#263934] px-3 py-2.5 text-right" />
                    <SortableTh label="العملات" sortKey="currencyLabel" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="center" className="border border-slate-200 dark:border-[#263934] px-3 py-2.5 text-center" />
                    <SortableTh label="مدين" sortKey="debit" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="border border-slate-200 dark:border-[#263934] px-3 py-2.5 text-left" />
                    <SortableTh label="دائن" sortKey="credit" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="border border-slate-200 dark:border-[#263934] px-3 py-2.5 text-left" />
                    <SortableTh label="الرصيد الحالي" sortKey="balance" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="border border-slate-200 dark:border-[#263934] px-3 py-2.5 text-left" />
                    <th className="border border-slate-200 dark:border-[#263934] px-3 py-2.5 text-center">كشف الحساب</th>
                  </tr>
                </thead>
                <tbody>
                  {balancesPagination.paginatedItems.map((r) => (
                    <tr
                      key={r.id}
                      onClick={() => handleOpenStatementPage(r.id)}
                      className="hover:bg-teal-50/50 dark:hover:bg-[#192723] cursor-pointer transition-colors"
                    >
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 font-mono">{r.code}</td>
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 font-semibold text-slate-900 dark:text-[#e6ede9]">
                        {r.name}
                        {r.subBadge && <span className="mr-1.5 text-[10px] font-normal text-slate-500">({r.subBadge})</span>}
                      </td>
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-slate-600 dark:text-[#a8bcb4]">{r.groupName}</td>
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-center font-mono text-[11px]">{r.currencyLabel}</td>
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left">{formatNum(r.debit)}</td>
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left">{formatNum(r.credit)}</td>
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left font-bold text-teal-800 dark:text-emerald-300">
                        {formatNum(r.balance)}
                      </td>
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-center">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenStatementPage(r.id);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-teal-700/40 dark:border-emerald-700/50 text-teal-800 dark:text-emerald-300 hover:bg-teal-50 dark:hover:bg-emerald-950/40 font-semibold cursor-pointer whitespace-nowrap"
                        >
                          <ExternalLink className="w-3 h-3" />
                          فتح الكشف
                        </button>
                      </td>
                    </tr>
                  ))}
                  {balancesRows.length === 0 && (
                    <tr>
                      <td colSpan={8} className="border border-slate-200 dark:border-[#263934] px-3 py-8 text-center text-slate-400">
                        لا توجد أرصدة مطابقة للمعايير المحددة
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot className="bg-slate-50 dark:bg-[#192723] font-bold">
                  <tr>
                    <td colSpan={4} className="border border-slate-200 dark:border-[#263934] px-3 py-2">الإجمالي العام ({balancesRows.length})</td>
                    <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left">{formatNum(balancesTotals.debit)}</td>
                    <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left">{formatNum(balancesTotals.credit)}</td>
                    <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left text-teal-900 dark:text-emerald-300">{formatNum(balancesTotals.balance)}</td>
                    <td className="border border-slate-200 dark:border-[#263934] px-3 py-2" />
                  </tr>
                </tfoot>
              </table>
            </div>

            <div className="no-print">
              <PaginationControls
                page={balancesPagination.page}
                pageSize={balancesPagination.pageSize}
                totalItems={balancesPagination.totalItems}
                totalPages={balancesPagination.totalPages}
                onPageChange={balancesPagination.setPage}
                onPageSizeChange={balancesPagination.setPageSize}
              />
            </div>

            <div className="print-only-table">
              <table className="w-full text-xs border-collapse border border-slate-300 tabular-nums">
                <thead className="bg-slate-100 text-slate-800">
                  <tr>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">الكود</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">الاسم / الحساب</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">المجموعة / التصنيف</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">مدين</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">دائن</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">الرصيد</th>
                  </tr>
                </thead>
                <tbody>
                  {balancesRows.map((r) => (
                    <tr key={r.id}>
                      <td className="border border-slate-300 px-2 py-1 font-mono">{r.code}</td>
                      <td className="border border-slate-300 px-2 py-1">{r.name}</td>
                      <td className="border border-slate-300 px-2 py-1">{r.groupName}</td>
                      <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.debit)}</td>
                      <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.credit)}</td>
                      <td className="border border-slate-300 px-2 py-1 text-left font-bold">{formatNum(r.balance)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-100 font-bold">
                  <tr>
                    <td colSpan={3} className="border border-slate-300 px-2 py-1.5">الإجمالي العام</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-left">{formatNum(balancesTotals.debit)}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-left">{formatNum(balancesTotals.credit)}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-left">{formatNum(balancesTotals.balance)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}

        {/* PARTY SUBLEDGER STATEMENT PAGE VIEW */}
        {subTab === 'party' && pageView === 'statement' && (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 tabular-nums">
              <div className="p-3 bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg">
                <div className="text-xs text-slate-500 dark:text-[#8fa59d]">الرصيد الافتتاحي</div>
                <div className="text-base font-bold text-slate-900 dark:text-[#e6ede9] mt-0.5">{formatNum(partyStatement.opening)}</div>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg">
                <div className="text-xs text-slate-500 dark:text-[#8fa59d]">إجمالي مدين</div>
                <div className="text-base font-bold text-rose-700 dark:text-rose-400 mt-0.5">{formatNum(partyStatement.totalDebit)}</div>
              </div>
              <div className="p-3 bg-slate-50 dark:bg-[#192723] border border-slate-200 dark:border-[#263934] rounded-lg">
                <div className="text-xs text-slate-500 dark:text-[#8fa59d]">إجمالي دائن</div>
                <div className="text-base font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">{formatNum(partyStatement.totalCredit)}</div>
              </div>
              <div className="p-3 bg-teal-50 dark:bg-emerald-950/50 border border-teal-200 dark:border-emerald-800/60 rounded-lg">
                <div className="text-xs text-teal-700 dark:text-emerald-400">الرصيد الحالي</div>
                <div className="text-base font-bold text-teal-900 dark:text-emerald-200 mt-0.5">{formatNum(partyStatement.closingBalance)}</div>
              </div>
            </div>

            {customerCreditInfo && (
              <div
                className={`p-3 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 tabular-nums ${
                  customerCreditInfo.exceeded
                    ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/60 text-rose-800 dark:text-rose-200'
                    : 'bg-slate-50 dark:bg-[#192723] border-slate-200 dark:border-[#263934] text-slate-700 dark:text-[#c7d5cf]'
                }`}
              >
                <span>
                  سقف الائتمان المعتمد للعميل: <strong>{formatNum(customerCreditInfo.limit)}</strong> · المديونية القائمة: <strong>{formatNum(customerCreditInfo.currentTotalBalance)}</strong>
                </span>
                <span className="font-bold">
                  {customerCreditInfo.exceeded
                    ? `متجاوز للسقف بمقدار ${formatNum(Math.abs(customerCreditInfo.remainingLimit))}`
                    : `الحد الائتماني المتاح: ${formatNum(customerCreditInfo.remainingLimit)}`}
                </span>
              </div>
            )}

            <div className="overflow-x-auto no-print">
              <table className="w-full text-sm border-collapse border border-slate-200 dark:border-[#263934] tabular-nums">
                <thead className="bg-slate-50 dark:bg-[#192723] text-slate-700 dark:text-[#c7d5cf]">
                  <tr>
                    <SortableTh label="التاريخ" sortKey="date" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-right" />
                    <SortableTh label="المرجع" sortKey="refNo" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-right" />
                    <SortableTh label="البيان والتفاصيل" sortKey="description" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-right" />
                    <SortableTh label="مدين" sortKey="debit" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left" />
                    <SortableTh label="دائن" sortKey="credit" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left" />
                    <SortableTh label="الرصيد" sortKey="balance" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left" />
                  </tr>
                </thead>
                <tbody>
                  <tr className="bg-slate-50/70 dark:bg-[#192723]/60 font-medium">
                    <td colSpan={5} className="border border-slate-200 dark:border-[#263934] px-3 py-2">رصيد افتتاحي مرحل</td>
                    <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left">{formatNum(partyStatement.opening)}</td>
                  </tr>
                  {partyPagination.paginatedItems.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2">{formatDateSlash(r.date)}</td>
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 font-mono text-xs">
                        {r.docType === 'invoice' && r.docId ? (
                          <button
                            type="button"
                            onClick={() => openInvoiceById(r.docId!)}
                            className="text-teal-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            {r.refNo}
                            <ExternalLink className="w-3 h-3 no-print" />
                          </button>
                        ) : (
                          r.refNo
                        )}
                      </td>
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2">{r.description}</td>
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left">{r.debit > 0 ? formatNum(r.debit) : '—'}</td>
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left">{r.credit > 0 ? formatNum(r.credit) : '—'}</td>
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left font-bold">{formatNum(r.balance)}</td>
                    </tr>
                  ))}
                  {sortedPartyRows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="border border-slate-200 dark:border-[#263934] px-3 py-8 text-center text-slate-400 dark:text-[#738a82]">لا توجد حركات خلال الفترة المحددة</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="no-print">
              <PaginationControls
                page={partyPagination.page}
                pageSize={partyPagination.pageSize}
                totalItems={partyPagination.totalItems}
                totalPages={partyPagination.totalPages}
                onPageChange={partyPagination.setPage}
                onPageSizeChange={partyPagination.setPageSize}
              />
            </div>

            <div className="print-only-table">
              <table className="w-full text-xs border-collapse border border-slate-300 tabular-nums">
                <thead className="bg-slate-100 text-slate-800">
                  <tr>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">التاريخ</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">المرجع</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">البيان والتفاصيل</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">مدين</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">دائن</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">الرصيد</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="bg-slate-50 font-medium">
                    <td colSpan={5} className="border border-slate-300 px-2 py-1.5">رصيد افتتاحي مرحل</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-left">{formatNum(partyStatement.opening)}</td>
                  </tr>
                  {sortedPartyRows.map((r) => (
                    <tr key={r.id}>
                      <td className="border border-slate-300 px-2 py-1">{formatDateSlash(r.date)}</td>
                      <td className="border border-slate-300 px-2 py-1 font-mono">{r.refNo}</td>
                      <td className="border border-slate-300 px-2 py-1">{r.description}</td>
                      <td className="border border-slate-300 px-2 py-1 text-left">{r.debit > 0 ? formatNum(r.debit) : '—'}</td>
                      <td className="border border-slate-300 px-2 py-1 text-left">{r.credit > 0 ? formatNum(r.credit) : '—'}</td>
                      <td className="border border-slate-300 px-2 py-1 text-left font-bold">{formatNum(r.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* GENERAL LEDGER */}
        {subTab === 'general-ledger' && glStatement.acc && (
          <>
            <div className="overflow-x-auto no-print">
              <table className="w-full text-sm border-collapse border border-slate-200 dark:border-[#263934] tabular-nums">
                <thead className="bg-slate-50 dark:bg-[#192723] text-slate-700 dark:text-[#c7d5cf]">
                  <tr>
                    <SortableTh label="التاريخ" sortKey="date" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-right" />
                    <SortableTh label="رقم القيد" sortKey="refNo" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-right" />
                    <SortableTh label="البيان" sortKey="description" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-right" />
                    <SortableTh label="مدين" sortKey="debit" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left" />
                    <SortableTh label="دائن" sortKey="credit" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left" />
                    <SortableTh label="الرصيد" sortKey="balance" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left" />
                  </tr>
                </thead>
                <tbody>
                  <tr className="bg-slate-50 dark:bg-[#192723] font-medium">
                    <td colSpan={5} className="border border-slate-200 dark:border-[#263934] px-3 py-2">الرصيد الافتتاحي المدور ({glStatement.acc.nature})</td>
                    <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left">{formatNum(glStatement.periodOpening)}</td>
                  </tr>
                  {glPagination.paginatedItems.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]/70">
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2">{formatDateSlash(r.date)}</td>
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 font-mono text-xs">{r.refNo}</td>
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2">{r.description}</td>
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left">{r.debit > 0 ? formatNum(r.debit) : '—'}</td>
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left">{r.credit > 0 ? formatNum(r.credit) : '—'}</td>
                      <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left font-bold">{formatNum(r.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <PaginationControls
                page={glPagination.page}
                pageSize={glPagination.pageSize}
                totalItems={glPagination.totalItems}
                totalPages={glPagination.totalPages}
                onPageChange={glPagination.setPage}
                onPageSizeChange={glPagination.setPageSize}
              />
            </div>

            <div className="print-only-table">
              <table className="w-full text-xs border-collapse border border-slate-300 tabular-nums">
                <thead className="bg-slate-100 text-slate-800">
                  <tr>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">التاريخ</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">رقم القيد</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-right">البيان</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">مدين</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">دائن</th>
                    <th className="border border-slate-300 px-2 py-1.5 text-left">الرصيد</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="bg-slate-50 font-medium">
                    <td colSpan={5} className="border border-slate-300 px-2 py-1.5">الرصيد الافتتاحي المدور ({glStatement.acc.nature})</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-left">{formatNum(glStatement.periodOpening)}</td>
                  </tr>
                  {sortedGlRows.map((r) => (
                    <tr key={r.id}>
                      <td className="border border-slate-300 px-2 py-1">{formatDateSlash(r.date)}</td>
                      <td className="border border-slate-300 px-2 py-1 font-mono">{r.refNo}</td>
                      <td className="border border-slate-300 px-2 py-1">{r.description}</td>
                      <td className="border border-slate-300 px-2 py-1 text-left">{r.debit > 0 ? formatNum(r.debit) : '—'}</td>
                      <td className="border border-slate-300 px-2 py-1 text-left">{r.credit > 0 ? formatNum(r.credit) : '—'}</td>
                      <td className="border border-slate-300 px-2 py-1 text-left font-bold">{formatNum(r.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* TRIAL BALANCE */}
        {subTab === 'trial-balance' && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse border border-slate-200 dark:border-[#263934] tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] text-slate-700 dark:text-[#c7d5cf]">
                <tr>
                  <SortableTh label="الكود" sortKey="code" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-right" />
                  <SortableTh label="اسم الحساب" sortKey="name" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-right" />
                  <SortableTh label="حركة مدين" sortKey="debitPeriod" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left" />
                  <SortableTh label="حركة دائن" sortKey="creditPeriod" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left" />
                  <SortableTh label="رصيد مدين" sortKey="endingDebit" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left" />
                  <SortableTh label="رصيد دائن" sortKey="endingCredit" sort={tableSort} onSort={(k) => setTableSort((p) => nextSortState(p, k))} align="left" className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left" />
                </tr>
              </thead>
              <tbody>
                {trialBalance.map((row) => (
                  <tr key={row.acc.id} className="hover:bg-slate-50/70 dark:hover:bg-[#192723]/70">
                    <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 font-mono text-xs">{row.acc.code}</td>
                    <td className="border border-slate-200 dark:border-[#263934] px-3 py-2">{row.acc.name}</td>
                    <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left">{formatNum(row.debitPeriod)}</td>
                    <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left">{formatNum(row.creditPeriod)}</td>
                    <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left font-semibold">{formatNum(row.endingDebit)}</td>
                    <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left font-semibold">{formatNum(row.endingCredit)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-100 dark:bg-[#192723] font-bold">
                <tr>
                  <td colSpan={2} className="border border-slate-200 dark:border-[#263934] px-3 py-2">الإجمالي العام</td>
                  <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left">{formatNum(trialBalance.reduce((s, r) => s + r.debitPeriod, 0))}</td>
                  <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left">{formatNum(trialBalance.reduce((s, r) => s + r.creditPeriod, 0))}</td>
                  <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left text-teal-900 dark:text-emerald-300">{formatNum(trialBalance.reduce((s, r) => s + r.endingDebit, 0))}</td>
                  <td className="border border-slate-200 dark:border-[#263934] px-3 py-2 text-left text-teal-900 dark:text-emerald-300">{formatNum(trialBalance.reduce((s, r) => s + r.endingCredit, 0))}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {/* INCOME STATEMENT */}
        {subTab === 'income-statement' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 tabular-nums">
            <div className="border border-slate-200 dark:border-[#263934] rounded-lg p-4 space-y-2">
              <h4 className="font-bold text-emerald-800 dark:text-emerald-300 border-b border-slate-200 dark:border-[#263934] pb-2">الإيرادات التشغيلية</h4>
              {incomeStatement.revenues.map((r) => (
                <div key={r.acc.id} className="flex justify-between text-sm">
                  <span>{r.acc.code} - {r.acc.name}</span>
                  <strong>{formatNum(r.endingCredit - r.endingDebit)}</strong>
                </div>
              ))}
              <div className="flex justify-between border-t border-slate-200 dark:border-[#263934] pt-2 font-bold text-emerald-900 dark:text-emerald-300">
                <span>إجمالي الإيرادات</span>
                <span>{formatNum(incomeStatement.totalRev)}</span>
              </div>
            </div>
            <div className="border border-slate-200 dark:border-[#263934] rounded-lg p-4 space-y-2">
              <h4 className="font-bold text-rose-800 dark:text-rose-300 border-b border-slate-200 dark:border-[#263934] pb-2">المصروفات</h4>
              {incomeStatement.expenses.map((r) => (
                <div key={r.acc.id} className="flex justify-between text-sm">
                  <span>{r.acc.code} - {r.acc.name}</span>
                  <strong>{formatNum(r.endingDebit - r.endingCredit)}</strong>
                </div>
              ))}
              <div className="flex justify-between border-t border-slate-200 dark:border-[#263934] pt-2 font-bold text-rose-900 dark:text-rose-300">
                <span>إجمالي المصروفات</span>
                <span>{formatNum(incomeStatement.totalExp)}</span>
              </div>
            </div>
            <div className="md:col-span-2 p-4 bg-teal-50 dark:bg-emerald-950/50 border border-teal-200 dark:border-emerald-800/60 rounded-lg flex justify-between items-center font-bold text-base text-teal-900 dark:text-emerald-200">
              <span>صافي الربح / الخسارة للفترة</span>
              <span>{formatNum(incomeStatement.netIncome)} ريال</span>
            </div>
          </div>
        )}

        {/* BALANCE SHEET */}
        {subTab === 'balance-sheet' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 tabular-nums">
            <div className="border border-slate-200 dark:border-[#263934] rounded-lg p-4 space-y-2">
              <h4 className="font-bold text-slate-900 dark:text-[#e6ede9] border-b border-slate-200 dark:border-[#263934] pb-2">الأصول</h4>
              {balanceSheet.assets.map((r) => (
                <div key={r.acc.id} className="flex justify-between text-sm">
                  <span>{r.acc.code} - {r.acc.name}</span>
                  <strong>{formatNum(r.endingDebit - r.endingCredit)}</strong>
                </div>
              ))}
              <div className="flex justify-between border-t border-slate-200 dark:border-[#263934] pt-2 font-bold text-teal-900 dark:text-emerald-300">
                <span>إجمالي الأصول</span>
                <span>{formatNum(balanceSheet.totalAssets)}</span>
              </div>
            </div>
            <div className="border border-slate-200 dark:border-[#263934] rounded-lg p-4 space-y-2">
              <h4 className="font-bold text-slate-900 dark:text-[#e6ede9] border-b border-slate-200 dark:border-[#263934] pb-2">الالتزامات وحقوق الملكية</h4>
              {balanceSheet.liabilities.map((r) => (
                <div key={r.acc.id} className="flex justify-between text-sm">
                  <span>{r.acc.code} - {r.acc.name}</span>
                  <strong>{formatNum(r.endingCredit - r.endingDebit)}</strong>
                </div>
              ))}
              {balanceSheet.equity.map((r) => (
                <div key={r.acc.id} className="flex justify-between text-sm">
                  <span>{r.acc.code} - {r.acc.name}</span>
                  <strong>{formatNum(r.endingCredit - r.endingDebit)}</strong>
                </div>
              ))}
              <div className="flex justify-between text-sm text-teal-800 dark:text-emerald-300">
                <span>صافي أرباح الفترة المرحلة</span>
                <strong>{formatNum(incomeStatement.netIncome)}</strong>
              </div>
              <div className="flex justify-between border-t border-slate-200 dark:border-[#263934] pt-2 font-bold text-teal-900 dark:text-emerald-300">
                <span>إجمالي الالتزامات وحقوق الملكية</span>
                <span>{formatNum(balanceSheet.totalLiabilities + balanceSheet.totalEquity)}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

