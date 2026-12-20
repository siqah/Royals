export const VAT_RATE = 0.16;

export function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

export function vatBreakdown(totalInclusive: number) {
  const total = roundMoney(totalInclusive);
  const taxable = roundMoney(total / (1 + VAT_RATE));
  const vat = roundMoney(total - taxable);
  return { taxable, vat, total, rate: VAT_RATE };
}

export function normalizeKePhone(input: string): string | null {
  const digits = input.replace(/\D/g, '');
  if (/^254[17]\d{8}$/.test(digits)) return digits;
  if (/^0[17]\d{8}$/.test(digits)) return `254${digits.slice(1)}`;
  if (/^[17]\d{8}$/.test(digits)) return `254${digits}`;
  return null;
}

export function formatKePhone(phone: string) {
  const normalized = normalizeKePhone(phone);
  if (!normalized) return phone;
  return `0${normalized.slice(3)}`;
}

export function isKraPin(value: string) {
  return /^[AP]\d{9}[A-Z]$/.test(value.trim().toUpperCase());
}

export function isMpesaCode(value: string) {
  return /^[A-Z0-9]{10}$/.test(value.trim().toUpperCase());
}

export function receiptNumber(id: number, at = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at).replace(/-/g, '');
  return `RYL-${parts}-${String(id).padStart(6, '0')}`;
}

export function nairobiDate(at = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}
