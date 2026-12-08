// DailySummaryService — pure aggregation rules for daily summaries (testable, no DB)
import type { PartyType } from './types';

export interface FarmerDailyAggregation {
  quantitiesReceived: number;
  quantitiesSold: number;
  quantitiesRemaining: number;
  totalSalesValue: number;
  commissionsAndFees: number;
  amountsPaidOut: number;
  balanceDue: number;
}

export interface CustomerDailyAggregation {
  invoiceCount: number;
  totalPurchases: number;
  payments: number;
  remainingBalance: number;
  returns: number;
}

export interface SupplierDailyAggregation {
  deliveries: number;
  quantitiesReceived: number;
  totalPurchaseValue: number;
  payments: number;
  balanceDue: number;
}

export type DailyAggregation = FarmerDailyAggregation | CustomerDailyAggregation | SupplierDailyAggregation;

export interface DailySummaryInputRow {
  orgId: string;
  partyType: PartyType;
  partyId: string;
  /** business date (YYYY-MM-DD) already converted to company timezone */
  businessDate: string;
  amount: number;
  quantity?: number;
  /** agency-owned stock vs farmer consignments must never be mixed */
  ownership: 'agency' | 'consignment';
  kind: string; // e.g. sale, payment, receipt, return
}

export interface DailySummaryEligibility {
  eligible: boolean;
  reason: string;
}

export interface EligibilityArgs {
  hadTransactions: boolean;
  dailySummaryEnabled: boolean;
  notificationsEnabled: boolean;
  phone: string;
  summaryCategoryEnabled: boolean;
  unsubscribed: boolean;
}

/**
 * Rule: summary goes only to parties that
 *  - had actual (posted) transactions that day
 *  - enabled the daily summary
 *  - have a valid phone
 *  - have not disabled this category / unsubscribed
 */
export function evaluateDailySummaryEligibility(args: EligibilityArgs): DailySummaryEligibility {
  if (!args.hadTransactions) return { eligible: false, reason: 'no_transactions' };
  if (!args.notificationsEnabled) return { eligible: false, reason: 'notifications_disabled' };
  if (args.unsubscribed) return { eligible: false, reason: 'unsubscribed' };
  if (!args.summaryCategoryEnabled) return { eligible: false, reason: 'summary_disabled' };
  if (!args.dailySummaryEnabled) return { eligible: false, reason: 'summary_disabled' };
  const digits = args.phone.replace(/\D/g, '');
  if (!args.phone || digits.length < 7) return { eligible: false, reason: 'invalid_phone' };
  return { eligible: true, reason: 'ok' };
}

/** Aggregate a party's posted rows for one day. Agency stock never mixes with consignments. */
export function aggregateDaily(rows: DailySummaryInputRow[]): DailyAggregation | null {
  if (rows.length === 0) return null;
  const first = rows[0];
  // consistency: a summary must never mix ownership domains
  const ownership = first.ownership;
  for (const r of rows) {
    if (r.ownership !== ownership) {
      throw new Error('mixed_ownership_in_summary');
    }
  }

  if (first.partyType === 'farmer') {
    const agg: FarmerDailyAggregation = {
      quantitiesReceived: 0,
      quantitiesSold: 0,
      quantitiesRemaining: 0,
      totalSalesValue: 0,
      commissionsAndFees: 0,
      amountsPaidOut: 0,
      balanceDue: 0,
    };
    for (const r of rows) {
      switch (r.kind) {
        case 'consignment_received':
          agg.quantitiesReceived += r.quantity ?? 0;
          break;
        case 'consignment_sold':
          agg.quantitiesSold += r.quantity ?? 0;
          agg.totalSalesValue += r.amount;
          break;
        case 'commission':
          agg.commissionsAndFees += r.amount;
          break;
        case 'payment':
          agg.amountsPaidOut += r.amount;
          break;
        default:
          break;
      }
    }
    agg.quantitiesRemaining = agg.quantitiesReceived - agg.quantitiesSold;
    agg.balanceDue = agg.totalSalesValue - agg.commissionsAndFees - agg.amountsPaidOut;
    return agg;
  }

  if (first.partyType === 'supplier') {
    const agg: SupplierDailyAggregation = {
      deliveries: 0,
      quantitiesReceived: 0,
      totalPurchaseValue: 0,
      payments: 0,
      balanceDue: 0,
    };
    for (const r of rows) {
      switch (r.kind) {
        case 'goods_receipt':
          agg.deliveries += 1;
          agg.quantitiesReceived += r.quantity ?? 0;
          agg.totalPurchaseValue += r.amount;
          break;
        case 'payment':
          agg.payments += r.amount;
          break;
        default:
          break;
      }
    }
    agg.balanceDue = agg.totalPurchaseValue - agg.payments;
    return agg;
  }

  // customer (default)
  const agg: CustomerDailyAggregation = {
    invoiceCount: 0,
    totalPurchases: 0,
    payments: 0,
    remainingBalance: 0,
    returns: 0,
  };
  for (const r of rows) {
    switch (r.kind) {
      case 'invoice':
        agg.invoiceCount += 1;
        agg.totalPurchases += r.amount;
        break;
      case 'payment':
        agg.payments += r.amount;
        break;
      case 'return':
        agg.returns += r.amount;
        break;
      default:
        break;
    }
  }
  agg.remainingBalance = agg.totalPurchases - agg.payments - agg.returns;
  return agg;
}

/** Uniqueness: one summary per party per day per company (key used for upsert). */
export function summaryKey(orgId: string, partyType: string, partyId: string, date: string): string {
  return `${orgId}:${partyType}:${partyId}:${date}`;
}

/** Format aggregation into a WhatsApp/SMS friendly Arabic summary body. */
export function formatDailySummary(
  partyName: string,
  companyName: string,
  date: string,
  agg: DailyAggregation,
  currency: string,
): string {
  const lines: string[] = [];
  lines.push(`السلام عليكم ${partyName}`);
  lines.push(`ملخص حركتكم لدى ${companyName} بتاريخ ${date}:`);
  if ('quantitiesSold' in agg) {
    lines.push(`• الكميات المستلمة: ${agg.quantitiesReceived}`);
    lines.push(`• الكميات المباعة: ${agg.quantitiesSold}`);
    lines.push(`• الكميات المتبقية: ${agg.quantitiesRemaining}`);
    lines.push(`• إجمالي المبيعات: ${agg.totalSalesValue} ${currency}`);
    lines.push(`• العمولات والمصاريف: ${agg.commissionsAndFees} ${currency}`);
    lines.push(`• المصروف: ${agg.amountsPaidOut} ${currency}`);
    lines.push(`• الرصيد المستحق: ${agg.balanceDue} ${currency}`);
  } else if ('invoiceCount' in agg) {
    lines.push(`• عدد الفواتير: ${agg.invoiceCount}`);
    lines.push(`• إجمالي المشتريات: ${agg.totalPurchases} ${currency}`);
    lines.push(`• المدفوعات: ${agg.payments} ${currency}`);
    lines.push(`• المرتجعات: ${agg.returns} ${currency}`);
    lines.push(`• الرصيد المتبقي: ${agg.remainingBalance} ${currency}`);
  } else {
    lines.push(`• التوريدات: ${agg.deliveries}`);
    lines.push(`• إجمالي المشتريات: ${agg.totalPurchaseValue} ${currency}`);
    lines.push(`• المدفوعات: ${agg.payments} ${currency}`);
    lines.push(`• الرصيد المستحق: ${agg.balanceDue} ${currency}`);
  }
  lines.push('شكراً لتعاملكم معنا.');
  return lines.join('\n');
}
