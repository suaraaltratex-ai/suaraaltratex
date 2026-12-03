// Session tokens are held strictly in JS memory (never localStorage or sessionStorage)
let authTokenMemory: string | null = null;
let anonTokenMemory: string | null = null;

export function setAuthToken(token: string | null): void {
  authTokenMemory = token;
}

export function getAuthToken(): string | null {
  return authTokenMemory;
}

export function setAnonToken(token: string | null): void {
  anonTokenMemory = token;
}

export function getAnonToken(): string | null {
  return anonTokenMemory;
}

function isNetworkFetchError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === 'TypeError') return true;
  return /failed to fetch|networkerror|load failed|fetch/i.test(err.message);
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function pingServerHealth(): Promise<boolean> {
  try {
    const res = await fetch('/api/health', { method: 'GET', cache: 'no-store' });
    return res.ok;
  } catch {
    return false;
  }
}

export async function apiRequest<T = unknown>(
  url: string,
  options: RequestInit & { useAnonToken?: boolean; retryOnNetworkError?: boolean } = {}
): Promise<T> {
  const { useAnonToken, retryOnNetworkError, headers: customHeaders, body, ...rest } = options;
  const headers = new Headers(customHeaders);

  const token = useAnonToken ? anonTokenMemory : authTokenMemory;
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (body && !(body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const method = (rest.method || 'GET').toUpperCase();
  const canRetry = method === 'GET' || method === 'HEAD' || Boolean(retryOnNetworkError);

  let response: Response;
  try {
    response = await fetch(url, {
      ...rest,
      headers,
      body,
    });
  } catch (err) {
    if (isNetworkFetchError(err) && canRetry) {
      await waitMs(450);
      const healthy = await pingServerHealth();
      if (healthy) {
        const retryHeaders = new Headers(headers);
        if (method !== 'GET' && method !== 'HEAD') {
          retryHeaders.set('X-Retry-After-Network-Error', '1');
        }
        try {
          response = await fetch(url, {
            ...rest,
            headers: retryHeaders,
            body,
          });
        } catch {
          throw new Error(
            'Koneksi ke server terputus sementara saat mengirim data. Silakan coba kirim ulang beberapa detik lagi.'
          );
        }
      } else {
        throw new Error(
          'Server sedang memuat ulang atau koneksi terputus sementara. Tunggu beberapa detik lalu coba lagi.'
        );
      }
    } else if (isNetworkFetchError(err)) {
      throw new Error(
        'Koneksi ke server terputus sementara. Periksa jaringan Anda atau muat ulang halaman lalu coba lagi.'
      );
    } else {
      throw err;
    }
  }

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : await response.text();

  if (!response.ok) {
    const errMsg =
      typeof data === 'object' && data && 'error' in data
        ? String((data as { error: string }).error)
        : `Permintaan gagal (HTTP ${response.status})`;
    throw new Error(errMsg);
  }

  return data as T;
}

export async function downloadProtectedFile(url: string, filename: string, useAnon = false): Promise<void> {
  const token = useAnon ? anonTokenMemory : authTokenMemory;
  let res: Response;
  try {
    res = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  } catch (err) {
    if (isNetworkFetchError(err)) {
      throw new Error('Koneksi terputus saat mengunduh berkas. Silakan coba beberapa saat lagi.');
    }
    throw err;
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Gagal mengunduh file.' }));
    throw new Error(err.error || 'Gagal mengunduh file.');
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}
