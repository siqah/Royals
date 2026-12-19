export function ksh(value: number) {
  return `KSh${Math.round(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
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
