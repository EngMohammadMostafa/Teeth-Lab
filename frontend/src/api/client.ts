/** Fetch wrapper for the /api/v1 contract: envelope unwrapping and single-flight token refresh. */
import type { Page } from './types';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: { field?: string; message?: string }[] = [],
  ) {
    super(message);
  }
}

interface Tokens { accessToken: string; refreshToken: string }
const KEY = 'teethlab.tokens';

export const tokens = {
  get: (): Tokens | null => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Tokens | null;
    } catch {
      return null;
    }
  },
  set: (value: Tokens | null) => {
    if (value) localStorage.setItem(KEY, JSON.stringify(value));
    else localStorage.removeItem(KEY);
  },
};

let onSignedOut = () => {};
export const setSignedOutHandler = (handler: () => void) => {
  onSignedOut = handler;
};

let refreshing: Promise<boolean> | null = null;

function refresh(): Promise<boolean> {
  refreshing ??= (async () => {
    const current = tokens.get();
    if (!current) return false;
    const res = await fetch('/api/v1/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: current.refreshToken }),
    });
    if (!res.ok) {
      // Another tab may have rotated the token in the meantime.
      return tokens.get()?.refreshToken !== current.refreshToken;
    }
    const body = (await res.json()) as { data: Tokens };
    tokens.set({ accessToken: body.data.accessToken, refreshToken: body.data.refreshToken });
    return true;
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function send(url: string, init: RequestInit, retry = true): Promise<Response> {
  const headers = new Headers(init.headers);
  const access = tokens.get()?.accessToken;
  if (access) headers.set('Authorization', `Bearer ${access}`);
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'تعذر الاتصال بالخادم، تحقق من الشبكة');
  }
  if (res.status === 401 && access && retry) {
    if (await refresh()) return send(url, init, false);
    tokens.set(null);
    onSignedOut();
  }
  return res;
}

async function toError(res: Response) {
  const body = (await res.json().catch(() => null)) as { error?: { code: string; message: string; details?: [] } } | null;
  return new ApiError(
    res.status,
    body?.error?.code ?? 'UNKNOWN',
    body?.error?.message ?? 'حدث خطأ غير متوقع',
    body?.error?.details,
  );
}

export type Query = Record<string, string | number | boolean | null | undefined>;

export function withQuery(path: string, query?: Query) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `${path}?${text}` : path;
}

async function request(method: string, path: string, body?: unknown) {
  const isForm = body instanceof FormData;
  const res = await send(`/api/v1${path}`, {
    method,
    headers: body === undefined || isForm ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
  if (!res.ok) throw await toError(res);
  return res.json();
}

const data = async <T>(method: string, path: string, body?: unknown) => ((await request(method, path, body)) as { data: T }).data;

export const api = {
  get: <T>(path: string, query?: Query) => data<T>('GET', withQuery(path, query)),
  page: <T>(path: string, query?: Query) => request('GET', withQuery(path, query)) as Promise<Page<T>>,
  post: <T>(path: string, body: unknown = {}) => data<T>('POST', path, body),
  put: <T>(path: string, body: unknown) => data<T>('PUT', path, body),
  patch: <T>(path: string, body: unknown = {}) => data<T>('PATCH', path, body),
  delete: <T>(path: string) => data<T>('DELETE', path),
};

/** Protected files are fetched with the bearer token, then handed to the browser as blobs. */
export async function fetchFile(url: string): Promise<Blob> {
  const res = await send(url, {});
  if (!res.ok) throw await toError(res);
  return res.blob();
}

export async function downloadFile(url: string, fileName: string) {
  const href = URL.createObjectURL(await fetchFile(url));
  const link = Object.assign(document.createElement('a'), { href, download: fileName });
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}
