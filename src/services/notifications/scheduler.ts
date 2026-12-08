// NotificationScheduler — pure scheduling math (testable, no timers, no DB)
import { summaryKey } from './dailySummaryService';

export interface SchedulePlan {
  /** next absolute run time in ms since epoch */
  runAtMs: number;
  kind: 'daily_summary' | 'reminder';
  key: string;
}

/** Compute the next occurrence of "HH:MM" in a fixed UTC offset (company timezone). */
export function nextDailyRun(nowMs: number, hhmm: string, tzOffsetMinutes: number): number {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(hhmm);
  if (!m) throw new Error('invalid_time_format');
  const h = Number(m[1]);
  const min = Number(m[2]);
  const localMs = nowMs + tzOffsetMinutes * 60_000;
  const local = new Date(localMs);
  local.setUTCHours(h, min, 0, 0);
  let target = local.getTime() - tzOffsetMinutes * 60_000;
  if (target <= nowMs) {
    target += 24 * 60 * 60_000;
  }
  return target;
}

/** Build the daily summary schedule for a party (idempotency key included). */
export function planDailySummary(args: {
  orgId: string;
  partyType: string;
  partyId: string;
  businessDate: string;
  nowMs: number;
  summaryTime: string;
  tzOffsetMinutes: number;
}): SchedulePlan {
  return {
    runAtMs: nextDailyRun(args.nowMs, args.summaryTime, args.tzOffsetMinutes),
    kind: 'daily_summary',
    key: summaryKey(args.orgId, args.partyType, args.partyId, args.businessDate),
  };
}

/** Reminder schedule: first occurrence at/after `fromMs` matching the interval days. */
export function planReminder(args: {
  fromMs: number;
  intervalDays: number;
  hhmm: string;
  tzOffsetMinutes: number;
  dueAnchorMs: number;
}): SchedulePlan {
  const base = nextDailyRun(Math.max(args.fromMs, args.dueAnchorMs), args.hhmm, args.tzOffsetMinutes);
  return { runAtMs: base, kind: 'reminder', key: `reminder:${base}` };
}

/** Zero-padded YYYY-MM-DD for a timestamp in a fixed offset (company timezone). */
export function businessDate(nowMs: number, tzOffsetMinutes: number): string {
  const d = new Date(nowMs + tzOffsetMinutes * 60_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}
