export function ksh(value: number) {
  return `KSh${Math.round(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function kshExact(value: number) {
  return `KSh${value.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function localPhone(phone: string | null) {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('254') && digits.length === 12) return `0${digits.slice(3)}`;
  return phone;
}

export function asset(path: string | null | undefined) {
  if (!path) return '';
  if (path.startsWith('http')) return path;
  return `${import.meta.env.VITE_API_URL || ''}${path}`;
}

export function stars(rating: number | null) {
  if (rating === null) return 'New';
  return `${rating.toFixed(1)} ★`;
}
