export const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000/api';

export function readToken(): string {
  return sessionStorage.getItem('Arvix_token') || '';
}

export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 30_000);
  const headers = new Headers(options.headers);
  const token = readToken();

  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) headers.set('Authorization', `Bearer ${token}`);

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
      signal: options.signal ?? controller.signal,
    });

    if (response.status === 204) return undefined as T;

    const payload = await response.json().catch(() => ({ error: 'Invalid server response.' }));
    if (!response.ok) {
      if (response.status === 401) {
        sessionStorage.removeItem('Arvix_token');
      }
      throw new Error(payload.error || `Request failed (${response.status})`);
    }
    return payload as T;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('The request timed out. Please try again.');
    }
    if (error instanceof TypeError) {
      throw new Error('Cannot connect to the API. Start the backend and PostgreSQL, then retry.');
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}
