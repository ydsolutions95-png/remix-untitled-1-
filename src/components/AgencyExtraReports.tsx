import React, { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Search } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { SortState } from '../types/accounting';
import {
  computeCurrenciesReport,
  computeCustomerInvoicesReport,
  computeCustomerSalesDetailedReport,
  computeCustomerSalesSummaryReport,
  computeFeesReport,
  computeSupplierInvoicesDetailedReport,
  computeSupplierInvoicesSummaryReport,
  exportToCsv,
  formatDateSlash,
  formatNum,
  isBranchAllowedForRecord,
  nextSortState,
  roundMoney,
  sortTableRows,
} from '../utils/format';
import { PaginationControls, usePagination } from './PaginationControls';
import { ReportLetterhead } from './PrintableVoucher';
import { SortableTh } from './SortableTh';

export type ExtraReportTab =
  | 'currencies'
  | 'fees'
  | 'customer-sales'
  | 'customer-sales-detailed'
  | 'customer-invoices'
  | 'supplier-invoices'
  | 'supplier-invoices-detailed';

export const EXTRA_REPORT_TITLES: Record<ExtraReportTab, string> = {
  currencies: 'تقرير العملات والحركات حسب العملة',
  fees: 'تقرير الرسوم على المبيعات الآجلة',
  'customer-sales': 'تقرير مبيعات عميل (ملخص)',
  'customer-sales-detailed': 'تقرير مبيعات عميل تفصيلي',
  'customer-invoices': 'تقرير فواتير عميل',
  'supplier-invoices': 'تقرير فواتير الموردين (ملخص)',
  'supplier-invoices-detailed': 'تقرير فواتير الموردين تفصيلي',
};

interface AgencyExtraReportsProps {
  reportType: ExtraReportTab;
  fromDate: string;
  toDate: string;
  selectedCurrencies: string[];
  selectedCustomerIds: string[];
  selectedSupplierIds: string[];
  selectedSupplierGroupIds: string[];
  selectedCustomerGroupIds: string[];
  selectedBranchIds?: string[];
  selectedBrokerNames?: string[];
  includeDrafts: boolean;
  onRegisterCsvExporter?: (fn: () => void) => void;
}

export const AgencyExtraReports: React.FC<AgencyExtraReportsProps> = ({
  reportType,
  fromDate,
  toDate,
  selectedCurrencies,
  selectedCustomerIds,
  selectedSupplierIds,
  selectedSupplierGroupIds,
  selectedCustomerGroupIds,
  selectedBranchIds = [],
  selectedBrokerNames = [],
  includeDrafts,
  onRegisterCsvExporter,
}) => {
  const {
    currencies,
    invoices,
    vouchers,
    loans,
    settlements,
    journalEntries,
    farmers,
    creditBuyers,
    supplierGroups,
    customerGroups,
    permittedBranches,
    openInvoiceById,
    openLedgerForParty,
    notify,
  } = useErp();

  const [sortState, setSortState] = useState<SortState<string> | null>(null);
  const [itemSearch, setItemSearch] = useState('');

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
  const branchJournalEntries = useMemo(
    () => journalEntries.filter((d) => isBranchAllowedForRecord(d.branchId, selectedBranchIds, permittedBranches)),
    [journalEntries, selectedBranchIds, permittedBranches]
  );

  useEffect(() => {
    setSortState(null);
  }, [reportType]);

  const handleSort = (key: string) => setSortState((prev) => nextSortState(prev, key));

  // 1. Currencies Report
  const currencyRows = useMemo(() => {
    const raw = computeCurrenciesReport({
      currencies,
      invoices: branchInvoices,
      vouchers: branchVouchers,
      loans: branchLoans,
      settlements: branchSettlements,
      journalEntries: branchJournalEntries,
      fromDate,
      toDate,
      currencyCodes: selectedCurrencies,
    });
    return sortTableRows(raw, sortState, {
      code: (r) => r.code,
      name: (r) => r.name,
      exchangeRate: (r) => r.exchangeRate,
      invoiceCount: (r) => r.invoiceCount,
      invoiceTotalNative: (r) => r.invoiceTotalNative,
      invoiceTotalBase: (r) => r.invoiceTotalBase,
      receiptVouchersBase: (r) => r.receiptVouchersBase,
      paymentVouchersBase: (r) => r.paymentVouchersBase,
      netMovementBase: (r) => r.netMovementBase,
    });
  }, [currencies, branchInvoices, branchVouchers, branchLoans, branchSettlements, branchJournalEntries, fromDate, toDate, selectedCurrencies, sortState]);

  // 2. Fees Report
  const feesRows = useMemo(() => {
    const raw = computeFeesReport({
      invoices: branchInvoices,
      fromDate,
      toDate,
      customerIds: selectedCustomerIds,
      supplierIds: selectedSupplierIds,
      brokerNames: selectedBrokerNames,
      branchIds: selectedBranchIds,
      currencyCodes: selectedCurrencies,
    });
    return sortTableRows(raw, sortState, {
      refNo: (r) => r.refNo,
      date: (r) => r.date,
      customerName: (r) => r.customerName,
      farmerName: (r) => r.farmerName,
      brokerName: (r) => r.brokerName,
      item: (r) => r.item,
      qty: (r) => r.qty,
      feeNative: (r) => r.feeNative,
      feeBase: (r) => r.feeBase,
      currencyCode: (r) => r.currencyCode,
    });
  }, [branchInvoices, fromDate, toDate, selectedCustomerIds, selectedSupplierIds, selectedBrokerNames, selectedBranchIds, selectedCurrencies, sortState]);

  // 3. Customer Sales Summary
  const customerSalesRows = useMemo(() => {
    const raw = computeCustomerSalesSummaryReport({
      customers: creditBuyers,
      customerGroups,
      invoices: branchInvoices,
      vouchers: branchVouchers,
      fromDate,
      toDate,
      customerIds: selectedCustomerIds,
      groupIds: selectedCustomerGroupIds,
      currencyCodes: selectedCurrencies,
    });
    return sortTableRows(raw, sortState, {
      code: (r) => r.code,
      name: (r) => r.name,
      groupName: (r) => r.groupName,
      invoiceCount: (r) => r.invoiceCount,
      totalQty: (r) => r.totalQty,
      grossCreditSalesBase: (r) => r.grossCreditSalesBase,
      feesBase: (r) => r.feesBase,
      totalDebitBase: (r) => r.totalDebitBase,
      receiptsBase: (r) => r.receiptsBase,
      closingBalance: (r) => r.closingBalance,
    });
  }, [creditBuyers, customerGroups, branchInvoices, branchVouchers, fromDate, toDate, selectedCustomerIds, selectedCustomerGroupIds, selectedCurrencies, sortState]);

  // 4. Customer Sales Detailed
  const customerSalesDetailedRows = useMemo(() => {
    const raw = computeCustomerSalesDetailedReport({
      invoices: branchInvoices,
      fromDate,
      toDate,
      customerIds: selectedCustomerIds,
      currencyCodes: selectedCurrencies,
      itemSearch,
    });
    return sortTableRows(raw, sortState, {
      date: (r) => r.date,
      refNo: (r) => r.refNo,
      customerName: (r) => r.customerName,
      farmerName: (r) => r.farmerName,
      item: (r) => r.item,
      qty: (r) => r.qty,
      price: (r) => r.price,
      feesNative: (r) => r.feesNative,
      totalWithFeesBase: (r) => r.totalWithFeesBase,
      currencyCode: (r) => r.currencyCode,
    });
  }, [branchInvoices, fromDate, toDate, selectedCustomerIds, selectedCurrencies, itemSearch, sortState]);

  // 5. Customer Invoices
  const customerInvoicesRows = useMemo(() => {
    const raw = computeCustomerInvoicesReport({
      invoices: branchInvoices,
      fromDate,
      toDate,
      customerIds: selectedCustomerIds,
      currencyCodes: selectedCurrencies,
    });
    return sortTableRows(raw, sortState, {
      date: (r) => r.date,
      refNo: (r) => r.refNo,
      customerName: (r) => r.customerName,
      farmerName: (r) => r.farmerName,
      totalQty: (r) => r.totalQty,
      creditSalesBase: (r) => r.creditSalesBase,
      feesBase: (r) => r.feesBase,
      totalWithFeesBase: (r) => r.totalWithFeesBase,
      currencyCode: (r) => r.currencyCode,
    });
  }, [branchInvoices, fromDate, toDate, selectedCustomerIds, selectedCurrencies, sortState]);

  // 6. Supplier Invoices Summary
  const supplierSummaryRows = useMemo(() => {
    const raw = computeSupplierInvoicesSummaryReport({
      farmers,
      supplierGroups,
      invoices: branchInvoices,
      fromDate,
      toDate,
      supplierIds: selectedSupplierIds,
      groupIds: selectedSupplierGroupIds,
      currencyCodes: selectedCurrencies,
    });
    return sortTableRows(raw, sortState, {
      code: (r) => r.code,
      name: (r) => r.name,
      groupName: (r) => r.groupName,
      invoiceCount: (r) => r.invoiceCount,
      totalQty: (r) => r.totalQty,
      totalSalesBase: (r) => r.totalSalesBase,
      commissionBase: (r) => r.commissionBase,
      expensesBase: (r) => r.expensesBase,
      netPayableBase: (r) => r.netPayableBase,
      paidAmountBase: (r) => r.paidAmountBase,
      remainingBalanceBase: (r) => r.remainingBalanceBase,
    });
  }, [farmers, supplierGroups, branchInvoices, fromDate, toDate, selectedSupplierIds, selectedSupplierGroupIds, selectedCurrencies, sortState]);

  // 7. Supplier Invoices Detailed
  const supplierDetailedRows = useMemo(() => {
    const raw = computeSupplierInvoicesDetailedReport({
      invoices: branchInvoices,
      farmers,
      supplierGroups,
      fromDate,
      toDate,
      supplierIds: selectedSupplierIds,
      groupIds: selectedSupplierGroupIds,
      currencyCodes: selectedCurrencies,
      includeDrafts,
    });
    return sortTableRows(raw, sortState, {
      date: (r) => r.date,
      refNo: (r) => r.refNo,
      farmerName: (r) => r.farmerName,
      defaultItem: (r) => r.defaultItem,
      saleType: (r) => r.saleType,
      currencyCode: (r) => r.currencyCode,
      totalQty: (r) => r.totalQty,
      totalSales: (r) => r.totalSales,
      appliedCommission: (r) => r.appliedCommission,
      totalExpenses: (r) => r.totalExpenses,
      netPayable: (r) => r.netPayable,
      paidAmount: (r) => r.paidAmount,
      remainingBalance: (r) => r.remainingBalance,
    });
  }, [branchInvoices, farmers, supplierGroups, fromDate, toDate, selectedSupplierIds, selectedSupplierGroupIds, selectedCurrencies, includeDrafts, sortState]);

  // Pagination for active dataset
  const activeDataset = useMemo(() => {
    switch (reportType) {
      case 'currencies':
        return currencyRows;
      case 'fees':
        return feesRows;
      case 'customer-sales':
        return customerSalesRows;
      case 'customer-sales-detailed':
        return customerSalesDetailedRows;
      case 'customer-invoices':
        return customerInvoicesRows;
      case 'supplier-invoices':
        return supplierSummaryRows;
      case 'supplier-invoices-detailed':
        return supplierDetailedRows;
    }
  }, [
    reportType,
    currencyRows,
    feesRows,
    customerSalesRows,
    customerSalesDetailedRows,
    customerInvoicesRows,
    supplierSummaryRows,
    supplierDetailedRows,
  ]);

  const pagination = usePagination(activeDataset as unknown[], 25);

  useEffect(() => {
    if (!onRegisterCsvExporter) return;
    onRegisterCsvExporter(() => {
      if (reportType === 'currencies') {
        exportToCsv(
          `تقرير_العملات_${fromDate}_${toDate}.csv`,
          ['الرمز', 'العملة', 'سعر الصرف', 'عدد الفواتير', 'مبيعات بالعملة', 'مبيعات بالأساس', 'مقبوضات بالأساس', 'مدفوعات بالأساس', 'صافي الحركة'],
          currencyRows.map((r) => [r.code, r.name, r.exchangeRate, r.invoiceCount, r.invoiceTotalNative, r.invoiceTotalBase, r.receiptVouchersBase, r.paymentVouchersBase, r.netMovementBase])
        );
      } else if (reportType === 'fees') {
        exportToCsv(
          `تقرير_الرسوم_${fromDate}_${toDate}.csv`,
          ['التاريخ', 'المرجع', 'المزارع', 'الدلال', 'العميل', 'الصنف', 'الكمية', 'العملة', 'الرسوم بالعملة', 'الرسوم بالأساس'],
          feesRows.map((r) => [formatDateSlash(r.date), r.refNo, r.farmerName, r.brokerName, r.customerName, r.item, r.qty, r.currencyCode, r.feeNative, r.feeBase])
        );
      } else if (reportType === 'customer-sales') {
        exportToCsv(
          `تقرير_مبيعات_عميل_${fromDate}_${toDate}.csv`,
          ['الكود', 'العميل', 'المجموعة', 'الفواتير', 'الكمية', 'المبيعات الآجلة', 'الرسوم', 'إجمالي مدين', 'التحصيلات', 'الرصيد'],
          customerSalesRows.map((r) => [r.code, r.name, r.groupName, r.invoiceCount, r.totalQty, r.grossCreditSalesBase, r.feesBase, r.totalDebitBase, r.receiptsBase, r.closingBalance])
        );
      } else if (reportType === 'customer-sales-detailed') {
        exportToCsv(
          `تقرير_مبيعات_عميل_تفصيلي_${fromDate}_${toDate}.csv`,
          ['التاريخ', 'المرجع', 'العميل', 'المزارع', 'الصنف', 'الكمية', 'السعر', 'الرسوم', 'الإجمالي بالعملة', 'العملة', 'الإجمالي بالأساس'],
          customerSalesDetailedRows.map((r) => [formatDateSlash(r.date), r.refNo, r.customerName, r.farmerName, r.item, r.qty, r.price, r.feesNative, r.totalWithFeesNative, r.currencyCode, r.totalWithFeesBase])
        );
      } else if (reportType === 'customer-invoices') {
        exportToCsv(
          `تقرير_فواتير_عميل_${fromDate}_${toDate}.csv`,
          ['التاريخ', 'المرجع', 'العميل', 'المزارع', 'الأصناف', 'الكمية', 'المبيعات بالأساس', 'الرسوم بالأساس', 'الإجمالي بالأساس'],
          customerInvoicesRows.map((r) => [formatDateSlash(r.date), r.refNo, r.customerName, r.farmerName, r.itemsSummary, r.totalQty, r.creditSalesBase, r.feesBase, r.totalWithFeesBase])
        );
      } else if (reportType === 'supplier-invoices') {
        exportToCsv(
          `تقرير_فواتير_الموردين_${fromDate}_${toDate}.csv`,
          ['الكود', 'المورد', 'المجموعة', 'عدد الفواتير', 'الكمية', 'إجمالي المبيعات', 'العمولة', 'المصاريف', 'الصافي', 'المسدد', 'المتبقي'],
          supplierSummaryRows.map((r) => [r.code, r.name, r.groupName, r.invoiceCount, r.totalQty, r.totalSalesBase, r.commissionBase, r.expensesBase, r.netPayableBase, r.paidAmountBase, r.remainingBalanceBase])
        );
      } else {
        exportToCsv(
          `تقرير_فواتير_الموردين_تفصيلي_${fromDate}_${toDate}.csv`,
          ['التاريخ', 'المرجع', 'المورد', 'الصنف', 'نوع البيع', 'العملة', 'الكمية', 'الإجمالي', 'العمولة', 'المصاريف', 'الصافي', 'المسدد', 'المتبقي'],
          supplierDetailedRows.map((r) => [formatDateSlash(r.date), r.refNo, r.farmerName, r.defaultItem, r.saleType, r.currencyCode, r.totalQty, r.totalSales, r.appliedCommission, r.totalExpenses, r.netPayable, r.paidAmount, r.remainingBalance])
        );
      }
      notify('success', `تم تصدير ${EXTRA_REPORT_TITLES[reportType]} بصيغة CSV`);
    });
  }, [
    onRegisterCsvExporter,
    reportType,
    fromDate,
    toDate,
    currencyRows,
    feesRows,
    customerSalesRows,
    customerSalesDetailedRows,
    customerInvoicesRows,
    supplierSummaryRows,
    supplierDetailedRows,
    notify,
  ]);

  const title = EXTRA_REPORT_TITLES[reportType];
  const subtitle = `الفترة من ${formatDateSlash(fromDate)} إلى ${formatDateSlash(toDate)}`;

  return (
    <div className="space-y-4">
      {reportType === 'customer-sales-detailed' && (
        <div className="erp-card p-3 flex items-center gap-2 no-print">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            value={itemSearch}
            onChange={(e) => setItemSearch(e.target.value)}
            placeholder="تصفية باسم الصنف في المبيعات التفصيلية..."
            className="w-full max-w-sm bg-paper border border-slate-300 dark:border-[#324942] rounded-lg px-3 py-1.5 text-xs"
          />
        </div>
      )}

      {/* 1. Currencies Report */}
      {reportType === 'currencies' && (
        <div className="erp-card overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-[#263934] flex items-center justify-between no-print">
            <h3 className="font-bold text-slate-900 dark:text-[#e6ede9] text-sm">{title}</h3>
            <span className="text-xs text-slate-500">{currencyRows.length} عملات</span>
          </div>
          <div className="overflow-x-auto no-print">
            <table className="w-full text-xs tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <SortableTh label="الرمز" sortKey="code" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="العملة" sortKey="name" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="سعر الصرف" sortKey="exchangeRate" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="الفواتير" sortKey="invoiceCount" sort={sortState} onSort={handleSort} align="center" className="px-3 py-2.5 text-center" />
                  <SortableTh label="المبيعات (بالعملة)" sortKey="invoiceTotalNative" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="المبيعات (بالأساس)" sortKey="invoiceTotalBase" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="المقبوضات (أساس)" sortKey="receiptVouchersBase" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="المدفوعات (أساس)" sortKey="paymentVouchersBase" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="صافي الحركة (أساس)" sortKey="netMovementBase" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {(pagination.paginatedItems as typeof currencyRows).map((r) => (
                  <tr key={r.code} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                    <td className="px-3 py-2.5 font-mono font-bold">{r.code}{r.isDefault ? ' (أساس)' : ''}</td>
                    <td className="px-3 py-2.5 font-medium">{r.name}</td>
                    <td className="px-3 py-2.5 text-left">{formatNum(r.exchangeRate)}</td>
                    <td className="px-3 py-2.5 text-center">{r.invoiceCount}</td>
                    <td className="px-3 py-2.5 text-left">{formatNum(r.invoiceTotalNative)} {r.symbol}</td>
                    <td className="px-3 py-2.5 text-left font-semibold">{formatNum(r.invoiceTotalBase)}</td>
                    <td className="px-3 py-2.5 text-left text-emerald-700 dark:text-emerald-400">{formatNum(r.receiptVouchersBase)}</td>
                    <td className="px-3 py-2.5 text-left text-rose-700 dark:text-rose-400">{formatNum(r.paymentVouchersBase)}</td>
                    <td className="px-3 py-2.5 text-left font-bold text-teal-800 dark:text-emerald-300">{formatNum(r.netMovementBase)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-50 dark:bg-[#192723] font-bold">
                <tr>
                  <td colSpan={3} className="px-3 py-2.5">الإجمالي بالأساس</td>
                  <td className="px-3 py-2.5 text-center">{currencyRows.reduce((s, r) => s + r.invoiceCount, 0)}</td>
                  <td className="px-3 py-2.5 text-left">—</td>
                  <td className="px-3 py-2.5 text-left">{formatNum(roundMoney(currencyRows.reduce((s, r) => s + r.invoiceTotalBase, 0)))}</td>
                  <td className="px-3 py-2.5 text-left">{formatNum(roundMoney(currencyRows.reduce((s, r) => s + r.receiptVouchersBase, 0)))}</td>
                  <td className="px-3 py-2.5 text-left">{formatNum(roundMoney(currencyRows.reduce((s, r) => s + r.paymentVouchersBase, 0)))}</td>
                  <td className="px-3 py-2.5 text-left">{formatNum(roundMoney(currencyRows.reduce((s, r) => s + r.netMovementBase, 0)))}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <div className="print-only-table bg-white text-slate-900 p-4">
            <ReportLetterhead title={title} subtitle={subtitle} />
            <table className="w-full text-xs border-collapse border border-slate-300 tabular-nums">
              <thead className="bg-slate-100">
                <tr>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">العملة</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">سعر الصرف</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-center">الفواتير</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">المبيعات (بالعملة)</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">المبيعات (بالأساس)</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">المقبوضات</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">المدفوعات</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">صافي الحركة</th>
                </tr>
              </thead>
              <tbody>
                {currencyRows.map((r) => (
                  <tr key={r.code}>
                    <td className="border border-slate-300 px-2 py-1 font-medium">{r.code} - {r.name}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.exchangeRate)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-center">{r.invoiceCount}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.invoiceTotalNative)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.invoiceTotalBase)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.receiptVouchersBase)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.paymentVouchersBase)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left font-bold">{formatNum(r.netMovementBase)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 2. Fees Report */}
      {reportType === 'fees' && (
        <div className="erp-card overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-[#263934] flex items-center justify-between no-print">
            <h3 className="font-bold text-slate-900 dark:text-[#e6ede9] text-sm">{title}</h3>
            <span className="text-xs font-bold text-teal-800 dark:text-emerald-300 tabular-nums">
              إجمالي الرسوم (أساس): {formatNum(roundMoney(feesRows.reduce((s, r) => s + r.feeBase, 0)))}
            </span>
          </div>
          <div className="overflow-x-auto no-print">
            <table className="w-full text-xs tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <SortableTh label="التاريخ" sortKey="date" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="المرجع" sortKey="refNo" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="المورد" sortKey="farmerName" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="الدلال" sortKey="brokerName" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="العميل" sortKey="customerName" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="الصنف" sortKey="item" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="الكمية" sortKey="qty" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="العملة" sortKey="currencyCode" sort={sortState} onSort={handleSort} align="center" className="px-3 py-2.5 text-center" />
                  <SortableTh label="الرسوم بالعملة" sortKey="feeNative" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="الرسوم بالأساس" sortKey="feeBase" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <th className="px-3 py-2.5 text-center">فتح</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {(pagination.paginatedItems as typeof feesRows).map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                    <td className="px-3 py-2">{formatDateSlash(r.date)}</td>
                    <td className="px-3 py-2 font-mono font-bold">{r.refNo}</td>
                    <td className="px-3 py-2">{r.farmerName}</td>
                    <td className="px-3 py-2 text-slate-600 dark:text-[#a8bcb4]">{r.brokerName || '—'}</td>
                    <td className="px-3 py-2 font-medium">{r.customerName}</td>
                    <td className="px-3 py-2">{r.item}</td>
                    <td className="px-3 py-2 text-left">{formatNum(r.qty)}</td>
                    <td className="px-3 py-2 text-center font-mono">{r.currencyCode}</td>
                    <td className="px-3 py-2 text-left">{formatNum(r.feeNative)}</td>
                    <td className="px-3 py-2 text-left font-bold text-teal-800 dark:text-emerald-300">{formatNum(r.feeBase)}</td>
                    <td className="px-3 py-2 text-center">
                      <button type="button" onClick={() => openInvoiceById(r.invoiceId)} className="text-teal-700 dark:text-emerald-400 cursor-pointer">
                        <ExternalLink className="w-3.5 h-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
                {feesRows.length === 0 && (
                  <tr><td colSpan={11} className="px-3 py-8 text-center text-slate-400">لا توجد رسوم مسجلة في الفترة المحددة</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="print-only-table bg-white text-slate-900 p-4">
            <ReportLetterhead title={title} subtitle={subtitle} />
            <table className="w-full text-xs border-collapse border border-slate-300 tabular-nums">
              <thead className="bg-slate-100">
                <tr>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">التاريخ</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">المرجع</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">المورد</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">الدلال</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">العميل</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">الصنف</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">الرسوم بالعملة</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">الرسوم بالأساس</th>
                </tr>
              </thead>
              <tbody>
                {feesRows.map((r) => (
                  <tr key={r.id}>
                    <td className="border border-slate-300 px-2 py-1">{formatDateSlash(r.date)}</td>
                    <td className="border border-slate-300 px-2 py-1 font-mono">{r.refNo}</td>
                    <td className="border border-slate-300 px-2 py-1">{r.farmerName}</td>
                    <td className="border border-slate-300 px-2 py-1">{r.brokerName || '—'}</td>
                    <td className="border border-slate-300 px-2 py-1">{r.customerName}</td>
                    <td className="border border-slate-300 px-2 py-1">{r.item}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.feeNative)} {r.currencyCode}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left font-bold">{formatNum(r.feeBase)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-100 font-bold">
                <tr>
                  <td colSpan={7} className="border border-slate-300 px-2 py-1.5">الإجمالي</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-left">{formatNum(roundMoney(feesRows.reduce((s, r) => s + r.feeBase, 0)))}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* 3. Customer Sales Summary */}
      {reportType === 'customer-sales' && (
        <div className="erp-card overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-[#263934] flex items-center justify-between no-print">
            <h3 className="font-bold text-slate-900 dark:text-[#e6ede9] text-sm">{title}</h3>
            <span className="text-xs font-bold text-teal-800 dark:text-emerald-300 tabular-nums">
              إجمالي المبيعات بالرسوم: {formatNum(roundMoney(customerSalesRows.reduce((s, r) => s + r.totalDebitBase, 0)))}
            </span>
          </div>
          <div className="overflow-x-auto no-print">
            <table className="w-full text-xs tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <SortableTh label="الكود" sortKey="code" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="العميل" sortKey="name" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="المجموعة" sortKey="groupName" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="الفواتير" sortKey="invoiceCount" sort={sortState} onSort={handleSort} align="center" className="px-3 py-2.5 text-center" />
                  <SortableTh label="الكمية" sortKey="totalQty" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="المبيعات الآجلة" sortKey="grossCreditSalesBase" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="الرسوم" sortKey="feesBase" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="الإجمالي بالرسوم" sortKey="totalDebitBase" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="التحصيلات" sortKey="receiptsBase" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="الرصيد" sortKey="closingBalance" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <th className="px-3 py-2.5 text-center">كشف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {(pagination.paginatedItems as typeof customerSalesRows).map((r) => (
                  <tr key={r.customerId} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                    <td className="px-3 py-2 font-mono">{r.code}</td>
                    <td className="px-3 py-2 font-semibold">{r.name}</td>
                    <td className="px-3 py-2 text-slate-600 dark:text-[#a8bcb4]">{r.groupName}</td>
                    <td className="px-3 py-2 text-center">{r.invoiceCount}</td>
                    <td className="px-3 py-2 text-left">{formatNum(r.totalQty)}</td>
                    <td className="px-3 py-2 text-left">{formatNum(r.grossCreditSalesBase)}</td>
                    <td className="px-3 py-2 text-left">{formatNum(r.feesBase)}</td>
                    <td className="px-3 py-2 text-left font-semibold">{formatNum(r.totalDebitBase)}</td>
                    <td className="px-3 py-2 text-left text-emerald-700 dark:text-emerald-400">{formatNum(r.receiptsBase)}</td>
                    <td className="px-3 py-2 text-left font-bold text-rose-700 dark:text-rose-400">{formatNum(r.closingBalance)}</td>
                    <td className="px-3 py-2 text-center">
                      <button type="button" onClick={() => openLedgerForParty('customer', r.customerId)} className="text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer">الكشف</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="print-only-table bg-white text-slate-900 p-4">
            <ReportLetterhead title={title} subtitle={subtitle} />
            <table className="w-full text-xs border-collapse border border-slate-300 tabular-nums">
              <thead className="bg-slate-100">
                <tr>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">العميل</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-center">الفواتير</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">الكمية</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">المبيعات</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">الرسوم</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">الإجمالي</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">التحصيلات</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">الرصيد</th>
                </tr>
              </thead>
              <tbody>
                {customerSalesRows.map((r) => (
                  <tr key={r.customerId}>
                    <td className="border border-slate-300 px-2 py-1">{r.code} - {r.name}</td>
                    <td className="border border-slate-300 px-2 py-1 text-center">{r.invoiceCount}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.totalQty)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.grossCreditSalesBase)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.feesBase)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left font-semibold">{formatNum(r.totalDebitBase)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.receiptsBase)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left font-bold">{formatNum(r.closingBalance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. Customer Sales Detailed */}
      {reportType === 'customer-sales-detailed' && (
        <div className="erp-card overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-[#263934] flex items-center justify-between no-print">
            <h3 className="font-bold text-slate-900 dark:text-[#e6ede9] text-sm">{title}</h3>
            <span className="text-xs font-bold text-teal-800 dark:text-emerald-300 tabular-nums">
              إجمالي الأسطر (أساس): {formatNum(roundMoney(customerSalesDetailedRows.reduce((s, r) => s + r.totalWithFeesBase, 0)))}
            </span>
          </div>
          <div className="overflow-x-auto no-print">
            <table className="w-full text-xs tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <SortableTh label="التاريخ" sortKey="date" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="الفاتورة" sortKey="refNo" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="العميل" sortKey="customerName" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="المزارع" sortKey="farmerName" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="الصنف" sortKey="item" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="الكمية" sortKey="qty" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="السعر" sortKey="price" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="الرسوم" sortKey="feesNative" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="العملة" sortKey="currencyCode" sort={sortState} onSort={handleSort} align="center" className="px-3 py-2.5 text-center" />
                  <SortableTh label="الإجمالي (أساس)" sortKey="totalWithFeesBase" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {(pagination.paginatedItems as typeof customerSalesDetailedRows).map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                    <td className="px-3 py-2">{formatDateSlash(r.date)}</td>
                    <td className="px-3 py-2 font-mono font-bold">
                      <button type="button" onClick={() => openInvoiceById(r.invoiceId)} className="text-teal-700 dark:text-emerald-400 hover:underline cursor-pointer">{r.refNo}</button>
                    </td>
                    <td className="px-3 py-2 font-medium">{r.customerName}</td>
                    <td className="px-3 py-2">{r.farmerName}</td>
                    <td className="px-3 py-2">{r.item}</td>
                    <td className="px-3 py-2 text-left">{formatNum(r.qty)}</td>
                    <td className="px-3 py-2 text-left">{formatNum(r.price)}</td>
                    <td className="px-3 py-2 text-left">{formatNum(r.feesNative)}</td>
                    <td className="px-3 py-2 text-center font-mono">{r.currencyCode}</td>
                    <td className="px-3 py-2 text-left font-bold">{formatNum(r.totalWithFeesBase)}</td>
                  </tr>
                ))}
                {customerSalesDetailedRows.length === 0 && (
                  <tr><td colSpan={10} className="px-3 py-8 text-center text-slate-400">لا توجد مبيعات تفصيلية مطابقة</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="print-only-table bg-white text-slate-900 p-4">
            <ReportLetterhead title={title} subtitle={subtitle} />
            <table className="w-full text-xs border-collapse border border-slate-300 tabular-nums">
              <thead className="bg-slate-100">
                <tr>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">التاريخ</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">الفاتورة</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">العميل</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">الصنف</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">الكمية</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">السعر</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">الرسوم</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">الإجمالي (أساس)</th>
                </tr>
              </thead>
              <tbody>
                {customerSalesDetailedRows.map((r) => (
                  <tr key={r.id}>
                    <td className="border border-slate-300 px-2 py-1">{formatDateSlash(r.date)}</td>
                    <td className="border border-slate-300 px-2 py-1 font-mono">{r.refNo}</td>
                    <td className="border border-slate-300 px-2 py-1">{r.customerName}</td>
                    <td className="border border-slate-300 px-2 py-1">{r.item}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.qty)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.price)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.feesNative)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left font-bold">{formatNum(r.totalWithFeesBase)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 5. Customer Invoices */}
      {reportType === 'customer-invoices' && (
        <div className="erp-card overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-[#263934] flex items-center justify-between no-print">
            <h3 className="font-bold text-slate-900 dark:text-[#e6ede9] text-sm">{title}</h3>
            <span className="text-xs font-bold text-teal-800 dark:text-emerald-300 tabular-nums">
              إجمالي فواتير العملاء: {formatNum(roundMoney(customerInvoicesRows.reduce((s, r) => s + r.totalWithFeesBase, 0)))}
            </span>
          </div>
          <div className="overflow-x-auto no-print">
            <table className="w-full text-xs tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <SortableTh label="التاريخ" sortKey="date" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="المرجع" sortKey="refNo" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="العميل" sortKey="customerName" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="المورد" sortKey="farmerName" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <th className="px-3 py-2.5 text-right">الأصناف</th>
                  <SortableTh label="الكمية" sortKey="totalQty" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="المبيعات (أساس)" sortKey="creditSalesBase" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="الرسوم (أساس)" sortKey="feesBase" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="الإجمالي" sortKey="totalWithFeesBase" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <th className="px-3 py-2.5 text-center">فتح</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {(pagination.paginatedItems as typeof customerInvoicesRows).map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                    <td className="px-3 py-2">{formatDateSlash(r.date)}</td>
                    <td className="px-3 py-2 font-mono font-bold">{r.refNo}</td>
                    <td className="px-3 py-2 font-medium">{r.customerName}</td>
                    <td className="px-3 py-2">{r.farmerName}</td>
                    <td className="px-3 py-2 max-w-[180px] truncate">{r.itemsSummary}</td>
                    <td className="px-3 py-2 text-left">{formatNum(r.totalQty)}</td>
                    <td className="px-3 py-2 text-left">{formatNum(r.creditSalesBase)}</td>
                    <td className="px-3 py-2 text-left">{formatNum(r.feesBase)}</td>
                    <td className="px-3 py-2 text-left font-bold text-teal-800 dark:text-emerald-300">{formatNum(r.totalWithFeesBase)}</td>
                    <td className="px-3 py-2 text-center">
                      <button type="button" onClick={() => openInvoiceById(r.invoiceId)} className="text-teal-700 dark:text-emerald-400 cursor-pointer">
                        <ExternalLink className="w-3.5 h-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
                {customerInvoicesRows.length === 0 && (
                  <tr><td colSpan={10} className="px-3 py-8 text-center text-slate-400">لا توجد فواتير عملاء في الفترة المحددة</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="print-only-table bg-white text-slate-900 p-4">
            <ReportLetterhead title={title} subtitle={subtitle} />
            <table className="w-full text-xs border-collapse border border-slate-300 tabular-nums">
              <thead className="bg-slate-100">
                <tr>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">التاريخ</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">المرجع</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">العميل</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">المورد</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">الكمية</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">المبيعات</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">الرسوم</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">الإجمالي</th>
                </tr>
              </thead>
              <tbody>
                {customerInvoicesRows.map((r) => (
                  <tr key={r.id}>
                    <td className="border border-slate-300 px-2 py-1">{formatDateSlash(r.date)}</td>
                    <td className="border border-slate-300 px-2 py-1 font-mono">{r.refNo}</td>
                    <td className="border border-slate-300 px-2 py-1">{r.customerName}</td>
                    <td className="border border-slate-300 px-2 py-1">{r.farmerName}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.totalQty)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.creditSalesBase)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.feesBase)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left font-bold">{formatNum(r.totalWithFeesBase)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 6. Supplier Invoices Summary */}
      {reportType === 'supplier-invoices' && (
        <div className="erp-card overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-[#263934] flex items-center justify-between no-print">
            <h3 className="font-bold text-slate-900 dark:text-[#e6ede9] text-sm">{title}</h3>
            <span className="text-xs font-bold text-teal-800 dark:text-emerald-300 tabular-nums">
              صافي مستحقات فواتير الموردين: {formatNum(roundMoney(supplierSummaryRows.reduce((s, r) => s + r.netPayableBase, 0)))}
            </span>
          </div>
          <div className="overflow-x-auto no-print">
            <table className="w-full text-xs tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <SortableTh label="الكود" sortKey="code" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="المورد / المزارع" sortKey="name" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="المجموعة" sortKey="groupName" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="الفواتير" sortKey="invoiceCount" sort={sortState} onSort={handleSort} align="center" className="px-3 py-2.5 text-center" />
                  <SortableTh label="الكمية" sortKey="totalQty" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="المبيعات" sortKey="totalSalesBase" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="العمولة" sortKey="commissionBase" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="المصاريف" sortKey="expensesBase" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="الصافي" sortKey="netPayableBase" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="المسدد" sortKey="paidAmountBase" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="المتبقي" sortKey="remainingBalanceBase" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {(pagination.paginatedItems as typeof supplierSummaryRows).map((r) => (
                  <tr key={r.farmerId} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                    <td className="px-3 py-2 font-mono">{r.code}</td>
                    <td className="px-3 py-2 font-semibold">
                      <button type="button" onClick={() => openLedgerForParty('supplier', r.farmerId)} className="hover:underline text-right cursor-pointer">{r.name}</button>
                    </td>
                    <td className="px-3 py-2 text-slate-600 dark:text-[#a8bcb4]">{r.groupName}</td>
                    <td className="px-3 py-2 text-center">{r.invoiceCount}</td>
                    <td className="px-3 py-2 text-left">{formatNum(r.totalQty)}</td>
                    <td className="px-3 py-2 text-left">{formatNum(r.totalSalesBase)}</td>
                    <td className="px-3 py-2 text-left">{formatNum(r.commissionBase)}</td>
                    <td className="px-3 py-2 text-left">{formatNum(r.expensesBase)}</td>
                    <td className="px-3 py-2 text-left font-semibold">{formatNum(r.netPayableBase)}</td>
                    <td className="px-3 py-2 text-left text-emerald-700 dark:text-emerald-400">{formatNum(r.paidAmountBase)}</td>
                    <td className="px-3 py-2 text-left font-bold text-teal-800 dark:text-emerald-300">{formatNum(r.remainingBalanceBase)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="print-only-table bg-white text-slate-900 p-4">
            <ReportLetterhead title={title} subtitle={subtitle} />
            <table className="w-full text-xs border-collapse border border-slate-300 tabular-nums">
              <thead className="bg-slate-100">
                <tr>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">المورد</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-center">الفواتير</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">الكمية</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">المبيعات</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">العمولة</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">المصاريف</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">الصافي</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">المسدد</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">المتبقي</th>
                </tr>
              </thead>
              <tbody>
                {supplierSummaryRows.map((r) => (
                  <tr key={r.farmerId}>
                    <td className="border border-slate-300 px-2 py-1">{r.code} - {r.name}</td>
                    <td className="border border-slate-300 px-2 py-1 text-center">{r.invoiceCount}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.totalQty)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.totalSalesBase)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.commissionBase)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.expensesBase)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left font-semibold">{formatNum(r.netPayableBase)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.paidAmountBase)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left font-bold">{formatNum(r.remainingBalanceBase)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 7. Supplier Invoices Detailed */}
      {reportType === 'supplier-invoices-detailed' && (
        <div className="erp-card overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-[#263934] flex items-center justify-between no-print">
            <h3 className="font-bold text-slate-900 dark:text-[#e6ede9] text-sm">{title}</h3>
            <span className="text-xs font-bold text-teal-800 dark:text-emerald-300 tabular-nums">
              عدد الفواتير: {supplierDetailedRows.length}
            </span>
          </div>
          <div className="overflow-x-auto no-print">
            <table className="w-full text-xs tabular-nums">
              <thead className="bg-slate-50 dark:bg-[#192723] text-slate-600 dark:text-[#a8bcb4]">
                <tr>
                  <SortableTh label="التاريخ" sortKey="date" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="المرجع" sortKey="refNo" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="المورد" sortKey="farmerName" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="الصنف" sortKey="defaultItem" sort={sortState} onSort={handleSort} className="px-3 py-2.5 text-right" />
                  <SortableTh label="نوع البيع" sortKey="saleType" sort={sortState} onSort={handleSort} align="center" className="px-3 py-2.5 text-center" />
                  <SortableTh label="العملة" sortKey="currencyCode" sort={sortState} onSort={handleSort} align="center" className="px-3 py-2.5 text-center" />
                  <SortableTh label="الكمية" sortKey="totalQty" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="الإجمالي" sortKey="totalSales" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="العمولة" sortKey="appliedCommission" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="المصاريف" sortKey="totalExpenses" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="الصافي" sortKey="netPayable" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="المسدد" sortKey="paidAmount" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <SortableTh label="المتبقي" sortKey="remainingBalance" sort={sortState} onSort={handleSort} align="left" className="px-3 py-2.5 text-left" />
                  <th className="px-3 py-2.5 text-center">فتح</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#22342f]">
                {(pagination.paginatedItems as typeof supplierDetailedRows).map((r) => (
                  <tr key={r.invoiceId} className="hover:bg-slate-50 dark:hover:bg-[#192723]">
                    <td className="px-3 py-2">{formatDateSlash(r.date)}</td>
                    <td className="px-3 py-2 font-mono font-bold">{r.refNo}</td>
                    <td className="px-3 py-2 font-medium">{r.farmerName}</td>
                    <td className="px-3 py-2">{r.defaultItem}</td>
                    <td className="px-3 py-2 text-center">{r.saleType}</td>
                    <td className="px-3 py-2 text-center font-mono">{r.currencyCode}</td>
                    <td className="px-3 py-2 text-left">{formatNum(r.totalQty)}</td>
                    <td className="px-3 py-2 text-left">{formatNum(r.totalSales)}</td>
                    <td className="px-3 py-2 text-left">{formatNum(r.appliedCommission)}</td>
                    <td className="px-3 py-2 text-left">{formatNum(r.totalExpenses)}</td>
                    <td className="px-3 py-2 text-left font-semibold">{formatNum(r.netPayable)}</td>
                    <td className="px-3 py-2 text-left text-emerald-700 dark:text-emerald-400">{formatNum(r.paidAmount)}</td>
                    <td className="px-3 py-2 text-left font-bold text-teal-800 dark:text-emerald-300">{formatNum(r.remainingBalance)}</td>
                    <td className="px-3 py-2 text-center">
                      <button type="button" onClick={() => openInvoiceById(r.invoiceId)} className="text-teal-700 dark:text-emerald-400 cursor-pointer">
                        <ExternalLink className="w-3.5 h-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
                {supplierDetailedRows.length === 0 && (
                  <tr><td colSpan={14} className="px-3 py-8 text-center text-slate-400">لا توجد فواتير موردين مطابقة</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="print-only-table bg-white text-slate-900 p-4">
            <ReportLetterhead title={title} subtitle={subtitle} />
            <table className="w-full text-xs border-collapse border border-slate-300 tabular-nums">
              <thead className="bg-slate-100">
                <tr>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">التاريخ</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">المرجع</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">المورد</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-right">الصنف</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-center">النوع</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">الإجمالي</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">العمولة</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">المصاريف</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">الصافي</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">المسدد</th>
                  <th className="border border-slate-300 px-2 py-1.5 text-left">المتبقي</th>
                </tr>
              </thead>
              <tbody>
                {supplierDetailedRows.map((r) => (
                  <tr key={r.invoiceId}>
                    <td className="border border-slate-300 px-2 py-1">{formatDateSlash(r.date)}</td>
                    <td className="border border-slate-300 px-2 py-1 font-mono">{r.refNo}</td>
                    <td className="border border-slate-300 px-2 py-1">{r.farmerName}</td>
                    <td className="border border-slate-300 px-2 py-1">{r.defaultItem}</td>
                    <td className="border border-slate-300 px-2 py-1 text-center">{r.saleType} ({r.currencyCode})</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.totalSales)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.appliedCommission)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.totalExpenses)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left font-semibold">{formatNum(r.netPayable)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left">{formatNum(r.paidAmount)}</td>
                    <td className="border border-slate-300 px-2 py-1 text-left font-bold">{formatNum(r.remainingBalance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="no-print">
        <PaginationControls
          page={pagination.page}
          pageSize={pagination.pageSize}
          totalItems={pagination.totalItems}
          totalPages={pagination.totalPages}
          onPageChange={pagination.setPage}
          onPageSizeChange={pagination.setPageSize}
        />
      </div>
    </div>
  );
};
