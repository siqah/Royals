export class ApiError extends Error {
  status: number;
  details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const base = import.meta.env.VITE_API_URL || '';

export async function api<T>(path: string, options: RequestInit = {}, retry = true): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(`${base}${path}`, { ...options, headers, credentials: 'include' });
  const skipRefresh = ['/api/auth/login', '/api/auth/register', '/api/auth/refresh', '/api/auth/logout'].some((prefix) => path.startsWith(prefix));
  if (response.status === 401 && retry && !skipRefresh) {
    const refresh = await fetch(`${base}/api/auth/refresh`, { method: 'POST', credentials: 'include' });
    if (refresh.ok) return api<T>(path, options, false);
  }
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new ApiError(response.status, 'The shop could not load');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof data.error === 'string' ? data.error : 'Request failed';
    throw new ApiError(response.status, message, data.details);
  }
  return data as T;
}
