const ONES = [
  '',
  'واحد',
  'اثنان',
  'ثلاثة',
  'أربعة',
  'خمسة',
  'ستة',
  'سبعة',
  'ثمانية',
  'تسعة',
  'عشرة',
  'أحد عشر',
  'اثنا عشر',
  'ثلاثة عشر',
  'أربعة عشر',
  'خمسة عشر',
  'ستة عشر',
  'سبعة عشر',
  'ثمانية عشر',
  'تسعة عشر',
];

const TENS = [
  '',
  'عشرة',
  'عشرون',
  'ثلاثون',
  'أربعون',
  'خمسون',
  'ستون',
  'سبعون',
  'ثمانون',
  'تسعون',
];

const HUNDREDS = [
  '',
  'مائة',
  'مائتان',
  'ثلاثمائة',
  'أربعمائة',
  'خمسمائة',
  'ستمائة',
  'سبعمائة',
  'ثمانمائة',
  'تسعمائة',
];

function convertThreeDigits(num: number): string {
  if (num === 0) return '';
  const parts: string[] = [];
  const h = Math.floor(num / 100);
  const rem = num % 100;

  if (h > 0) parts.push(HUNDREDS[h]);

  if (rem > 0) {
    if (rem < 20) {
      parts.push(ONES[rem]);
    } else {
      const t = Math.floor(rem / 10);
      const u = rem % 10;
      if (u > 0) {
        parts.push(`${ONES[u]} و${TENS[t]}`);
      } else {
        parts.push(TENS[t]);
      }
    }
  }

  return parts.join(' و');
}

function convertIntegerToArabic(num: number): string {
  if (num === 0) return 'صفر';
  if (num < 0) return `سالب ${convertIntegerToArabic(Math.abs(num))}`;

  const scales = [
    { divisor: 1_000_000_000, singular: 'مليار', dual: 'ملياران', plural: 'مليارات' },
    { divisor: 1_000_000, singular: 'مليون', dual: 'مليونان', plural: 'ملايين' },
    { divisor: 1_000, singular: 'ألف', dual: 'ألفان', plural: 'آلاف' },
  ];

  let remaining = Math.floor(num);
  const segments: string[] = [];

  for (const scale of scales) {
    const count = Math.floor(remaining / scale.divisor);
    if (count > 0) {
      remaining %= scale.divisor;
      if (count === 1) {
        segments.push(scale.singular);
      } else if (count === 2) {
        segments.push(scale.dual);
      } else if (count >= 3 && count <= 10) {
        segments.push(`${convertThreeDigits(count)} ${scale.plural}`);
      } else {
        segments.push(`${convertThreeDigits(count)} ${scale.singular}`);
      }
    }
  }

  if (remaining > 0) {
    segments.push(convertThreeDigits(remaining));
  }

  return segments.join(' و');
}

export function tafqeet(amount: number, currencyName = 'ريال', fractionName = 'فلس'): string {
  const abs = Math.abs(Number(amount) || 0);
  const intPart = Math.floor(abs);
  const decPart = Math.round((abs - intPart) * 100);

  const intWords = convertIntegerToArabic(intPart);
  let result = `${intWords} ${currencyName}`;
  if (decPart > 0) {
    result += ` و${convertIntegerToArabic(decPart)} ${fractionName}`;
  }
  return `فقط ${result} لا غير`;
}
