import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import {
  ERROR_CODES,
  SESSION_COOKIE_NAME,
  SESSION_RENEW_THRESHOLD_DAYS,
  SESSION_TTL_DAYS,
} from '../../shared/constants';
import { sha256Hex } from '../../shared/crypto';
import type { ApiErrorBody } from '../../shared/types';
import type { HonoEnv } from './env';

export function jsonError(
  c: Context<HonoEnv>,
  status: number,
  code: string,
  message: string,
  details?: unknown,
) {
  const body: ApiErrorBody = { error: { code, message, ...(details !== undefined ? { details } : {}) } };
  return c.json(body, status as 400);
}

export function isHttpsRequest(c: Context<HonoEnv>): boolean {
  const forwarded = c.req.header('x-forwarded-proto');
  if (forwarded) return forwarded.toLowerCase().includes('https');
  try {
    return new URL(c.req.url).protocol === 'https:';
  } catch {
    return true;
  }
}

export function setSessionCookie(c: Context<HonoEnv>, rawToken: string, expiresAt: Date): void {
  setCookie(c, SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: isHttpsRequest(c),
    sameSite: 'Lax',
    path: '/',
    expires: expiresAt,
  });
}

export function clearSessionCookie(c: Context<HonoEnv>): void {
  deleteCookie(c, SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: isHttpsRequest(c),
    sameSite: 'Lax',
    path: '/',
  });
}

/**
 * Security headers + privacy guard (NFR-002, NFR-003).
 */
export const securityHeadersMiddleware: MiddlewareHandler<HonoEnv> = async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('Cache-Control', c.req.path.startsWith('/api/') ? 'no-store' : 'public, max-age=0, must-revalidate');
};

/**
 * Strict Origin check for CSRF protection on mutating routes (api-contracts.md).
 */
export const csrfOriginMiddleware: MiddlewareHandler<HonoEnv> = async (c, next) => {
  const method = c.req.method.toUpperCase();
  if (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE') {
    const origin = c.req.header('Origin');
    if (origin) {
      const reqOrigin = new URL(c.req.url).origin;
      if (origin !== reqOrigin) {
        return jsonError(c, 403, ERROR_CODES.UNAUTHENTICATED, 'Cross-origin request rejected.');
      }
    }
  }
  await next();
};

/**
 * Enforces a valid session cookie on all protected /api/* routes (NFR-002, FR-001).
 * Extends session lifetime to +30 days when remaining lifetime < 29 days.
 */
export const requireAuthMiddleware: MiddlewareHandler<HonoEnv> = async (c, next) => {
  const token = getCookie(c, SESSION_COOKIE_NAME);
  if (!token) {
    return jsonError(c, 401, ERROR_CODES.UNAUTHENTICATED, 'Please sign in to continue.');
  }

  const tokenHash = await sha256Hex(token);
  const row = await c.env.DB.prepare(
    `SELECT s.token_hash, s.user_id, s.expires_at, u.username, u.enabled
     FROM sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?`,
  )
    .bind(tokenHash)
    .first<{
      token_hash: string;
      user_id: number;
      expires_at: string;
      username: string;
      enabled: number;
    }>();

  if (!row) {
    clearSessionCookie(c);
    return jsonError(c, 401, ERROR_CODES.SESSION_EXPIRED, 'Your session has expired. Please sign in again.');
  }

  const now = Date.now();
  const expiresMs = Date.parse(row.expires_at);
  if (!Number.isFinite(expiresMs) || expiresMs <= now) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    clearSessionCookie(c);
    return jsonError(c, 401, ERROR_CODES.SESSION_EXPIRED, 'Your session has expired. Please sign in again.');
  }

  if (row.enabled !== 1) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(row.user_id).run();
    clearSessionCookie(c);
    return jsonError(c, 403, ERROR_CODES.ACCOUNT_DISABLED, 'This account has been disabled.');
  }

  let currentExpiresAt = row.expires_at;
  const remainingMs = expiresMs - now;
  const thresholdMs = SESSION_RENEW_THRESHOLD_DAYS * 86_400_000;
  if (remainingMs < thresholdMs) {
    const newExpires = new Date(now + SESSION_TTL_DAYS * 86_400_000);
    currentExpiresAt = newExpires.toISOString();
    const nowIso = new Date(now).toISOString();
    await c.env.DB.prepare(
      'UPDATE sessions SET expires_at = ?, last_seen_at = ? WHERE token_hash = ?',
    )
      .bind(currentExpiresAt, nowIso, tokenHash)
      .run();
    setSessionCookie(c, token, newExpires);
  }

  c.set('user', { id: row.user_id, username: row.username });
  c.set('sessionTokenHash', tokenHash);
  c.set('sessionExpiresAt', currentExpiresAt);
  await next();
};
