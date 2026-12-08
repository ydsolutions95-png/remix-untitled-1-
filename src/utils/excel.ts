import * as XLSX from 'xlsx';

const MAX_EXCEL_BYTES = 5 * 1024 * 1024;
const MAX_EXCEL_ROWS = 2000;

export function exportToExcel(
  filename: string,
  sheetName: string,
  headers: string[],
  rows: (string | number | boolean | null | undefined)[][]
) {
  const safeSheet = sheetName.slice(0, 31) || 'Sheet1';
  const aoa = [headers, ...rows.map((r) => r.map((c) => (c === undefined || c === null ? '' : c)))];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = headers.map((h, idx) => {
    let maxLen = h.length;
    for (const row of rows.slice(0, 100)) {
      const len = String(row[idx] ?? '').length;
      if (len > maxLen) maxLen = len;
    }
    return { wch: Math.min(45, Math.max(12, maxLen + 4)) };
  });
  ws['!views'] = [{ RTL: true }];
  const wb = XLSX.utils.book_new();
  if (!wb.Workbook) wb.Workbook = {};
  wb.Workbook.Views = [{ RTL: true }];
  XLSX.utils.book_append_sheet(wb, ws, safeSheet);
  const outName = filename.toLowerCase().endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  XLSX.writeFile(wb, outName);
}

export function downloadExcelTemplate(
  filename: string,
  sheetName: string,
  columns: { header: string; sample?: string | number | boolean }[]
) {
  const headers = columns.map((c) => c.header);
  const sampleRow = columns.map((c) => (c.sample === undefined ? '' : c.sample));
  exportToExcel(filename, sheetName, headers, [sampleRow]);
}

export interface ParsedExcelResult {
  headers: string[];
  rows: Record<string, string>[];
}

export async function parseExcelFile(file: File): Promise<ParsedExcelResult> {
  if (file.size > MAX_EXCEL_BYTES) {
    throw new Error('حجم ملف الإكسل يتجاوز الحد الأقصى المسموح به (5 ميجابايت).');
  }
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('ملف الإكسل فارغ ولا يحتوي على أوراق عمل.');
  }
  const ws = wb.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
  if (rawRows.length === 0) {
    throw new Error('لا توجد صفوف بيانات داخل ملف الإكسل.');
  }
  if (rawRows.length > MAX_EXCEL_ROWS) {
    throw new Error(`عدد الصفوف في الملف (${rawRows.length}) يتجاوز الحد الأقصى (${MAX_EXCEL_ROWS} صف في المرة الواحدة).`);
  }

  const headerSet = new Set<string>();
  const rows: Record<string, string>[] = rawRows.map((raw) => {
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) {
      const trimmedKey = String(k).trim();
      if (!trimmedKey) continue;
      headerSet.add(trimmedKey);
      clean[trimmedKey] = String(v ?? '').trim();
    }
    return clean;
  });

  return {
    headers: Array.from(headerSet),
    rows,
  };
}

export function pickExcelField(row: Record<string, string>, candidates: string[]): string {
  for (const key of candidates) {
    if (key in row && row[key] !== '') return row[key];
  }
  const lowerMap = new Map<string, string>();
  for (const [k, v] of Object.entries(row)) {
    lowerMap.set(k.trim().toLowerCase(), v);
  }
  for (const key of candidates) {
    const val = lowerMap.get(key.trim().toLowerCase());
    if (val !== undefined && val !== '') return val;
  }
  return '';
}

export function parseExcelBoolean(raw: string): boolean {
  const norm = String(raw || '').trim().toLowerCase();
  return ['1', 'true', 'yes', 'نعم', 'صح', 'مفعل', 'y'].includes(norm);
}
