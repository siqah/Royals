export function ksh(value: number) {
  return `KES ${Math.round(value).toLocaleString('en-US')}`;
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
