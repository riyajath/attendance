import type { ApiErrorBody, UploadRowError } from '../../shared/types';
import { setMeta } from './db';

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  uploadErrors?: UploadRowError[];

  constructor(status: number, code: string, message: string, details?: unknown, uploadErrors?: UploadRowError[]) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.uploadErrors = uploadErrors;
  }
}

export function isNetworkError(err: unknown): boolean {
  return err instanceof TypeError || (err instanceof Error && /failed to fetch|network/i.test(err.message));
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { trackClockOffset?: boolean } = {},
): Promise<T> {
  const { trackClockOffset = false, headers, ...rest } = options;
  const t0 = Date.now();
  const response = await fetch(path, {
    credentials: 'include',
    headers: {
      ...(rest.body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...rest,
  });
  const t1 = Date.now();

  let data: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const errBody = data as (ApiErrorBody & { errors?: UploadRowError[] }) | null;
    const code = errBody?.error?.code ?? `HTTP_${response.status}`;
    const message = errBody?.error?.message ?? 'Request failed. Please try again.';
    throw new ApiError(response.status, code, message, errBody?.error?.details, errBody?.errors);
  }

  if (trackClockOffset && data && typeof data === 'object' && 'serverNow' in data) {
    const serverNowStr = (data as { serverNow?: unknown }).serverNow;
    if (typeof serverNowStr === 'string') {
      const serverMs = Date.parse(serverNowStr);
      if (Number.isFinite(serverMs)) {
        const offset = Math.round(serverMs - (t0 + t1) / 2);
        await setMeta('clockOffsetMs', offset);
      }
    }
  }

  return data as T;
}
