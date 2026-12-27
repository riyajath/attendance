import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import {
  ERROR_CODES,
  LOCKOUT_MINUTES,
  MAX_FAILED_ATTEMPTS,
  PBKDF2_ITERATIONS,
  SESSION_COOKIE_NAME,
  SESSION_TTL_DAYS,
} from '../../shared/constants';
import {
  hashServerDigest,
  hmacSha256Hex,
  randomTokenBase64Url,
  sha256Hex,
  timingSafeEqualStr,
} from '../../shared/crypto';
import { normalizeUsername } from '../../shared/validation';
import { getSettings } from './db';
import type { HonoEnv } from './env';
import {
  clearSessionCookie,
  jsonError,
  requireAuthMiddleware,
  setSessionCookie,
} from './middleware';

export const authRoutes = new Hono<HonoEnv>();

/**
 * Step 1 of PBKDF2-SHA256 handshake (api-contracts.md).
 * Always returns a 16-byte hex salt so account existence is never leaked.
 */
authRoutes.post('/challenge', async (c) => {
  let body: { username?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Invalid request body.');
  }

  const rawUsername = typeof body.username === 'string' ? body.username : '';
  const username = normalizeUsername(rawUsername);
  if (!username) {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Username is required.');
  }

  const user = await c.env.DB.prepare(
    'SELECT password_salt, enabled FROM users WHERE username = ?',
  )
    .bind(username)
    .first<{ password_salt: string; enabled: number }>();

  let salt: string;
  if (user && user.enabled === 1) {
    salt = user.password_salt;
  } else {
    const secret = c.env.DECOY_SALT_SECRET || 'fallback-decoy-key';
    salt = (await hmacSha256Hex(secret, `decoy:${username}`)).slice(0, 32);
  }

  return c.json({ salt, iterations: PBKDF2_ITERATIONS });
});

/**
 * Step 2 of PBKDF2-SHA256 handshake.
 * Server compares SHA-256(server_salt || client_digest) in constant time (< 1 ms CPU).
 */
authRoutes.post('/login', async (c) => {
  let body: { username?: unknown; digest?: unknown };
  try {
    body = await c.req.json();
  } catch {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Invalid request body.');
  }

  const username = normalizeUsername(typeof body.username === 'string' ? body.username : '');
  const digest = typeof body.digest === 'string' ? body.digest.trim() : '';

  if (!username || !digest) {
    return jsonError(c, 400, ERROR_CODES.VALIDATION_ERROR, 'Username and password are required.');
  }

  const user = await c.env.DB.prepare(
    `SELECT id, username, server_salt, password_hash, enabled, failed_attempts, locked_until
     FROM users WHERE username = ?`,
  )
    .bind(username)
    .first<{
      id: number;
      username: string;
      server_salt: string;
      password_hash: string;
      enabled: number;
      failed_attempts: number;
      locked_until: string | null;
    }>();

  if (!user) {
    return jsonError(c, 401, ERROR_CODES.INVALID_CREDENTIALS, 'Incorrect username or password.');
  }

  if (user.enabled !== 1) {
    return jsonError(c, 403, ERROR_CODES.ACCOUNT_DISABLED, 'This account has been disabled.');
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // Check lockout BEFORE verifying password (FR-001: refused even with the right password)
  if (user.locked_until) {
    const lockedMs = Date.parse(user.locked_until);
    if (Number.isFinite(lockedMs) && lockedMs > nowMs) {
      const minutesLeft = Math.max(1, Math.ceil((lockedMs - nowMs) / 60_000));
      return jsonError(
        c,
        423,
        ERROR_CODES.ACCOUNT_LOCKED,
        `Too many failed attempts. Account is locked for ${minutesLeft} more minute(s).`,
        { lockedUntil: user.locked_until },
      );
    }
  }

  const candidateHash = await hashServerDigest(user.server_salt, digest);
  const matched = timingSafeEqualStr(candidateHash, user.password_hash);

  if (!matched) {
    // If previous lockout already expired, restart counter from 1
    const prevExpired = user.locked_until ? Date.parse(user.locked_until) <= nowMs : false;
    const nextAttempts = (prevExpired ? 0 : user.failed_attempts) + 1;

    if (nextAttempts >= MAX_FAILED_ATTEMPTS) {
      const lockedUntil = new Date(nowMs + LOCKOUT_MINUTES * 60_000).toISOString();
      await c.env.DB.prepare(
        'UPDATE users SET failed_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?',
      )
        .bind(nextAttempts, lockedUntil, nowIso, user.id)
        .run();
      return jsonError(
        c,
        423,
        ERROR_CODES.ACCOUNT_LOCKED,
        `Too many failed attempts. Account is locked for ${LOCKOUT_MINUTES} minutes.`,
        { lockedUntil },
      );
    }

    await c.env.DB.prepare(
      'UPDATE users SET failed_attempts = ?, locked_until = NULL, updated_at = ? WHERE id = ?',
    )
      .bind(nextAttempts, nowIso, user.id)
      .run();

    const remaining = MAX_FAILED_ATTEMPTS - nextAttempts;
    return jsonError(
      c,
      401,
      ERROR_CODES.INVALID_CREDENTIALS,
      `Incorrect username or password. ${remaining} attempt(s) left before lockout.`,
    );
  }

  // Successful login: reset lockout counters & issue 30-day HttpOnly session cookie
  const rawToken = randomTokenBase64Url(32);
  const tokenHash = await sha256Hex(rawToken);
  const expiresAt = new Date(nowMs + SESSION_TTL_DAYS * 86_400_000);
  const expiresIso = expiresAt.toISOString();

  await c.env.DB.batch([
    c.env.DB.prepare(
      'UPDATE users SET failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?',
    ).bind(nowIso, user.id),
    c.env.DB.prepare(
      'INSERT INTO sessions (token_hash, user_id, expires_at, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)',
    ).bind(tokenHash, user.id, expiresIso, nowIso, nowIso),
  ]);

  setSessionCookie(c, rawToken, expiresAt);
  const settings = await getSettings(c.env.DB);
  return c.json({
    user: { id: user.id, username: user.username },
    settings,
    serverNow: new Date().toISOString(),
  });
});

authRoutes.post('/logout', async (c) => {
  const token = getCookie(c, SESSION_COOKIE_NAME);
  if (token) {
    const tokenHash = await sha256Hex(token);
    await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
  }
  clearSessionCookie(c);
  return c.json({ ok: true });
});

authRoutes.get('/me', requireAuthMiddleware, async (c) => {
  const settings = await getSettings(c.env.DB);
  return c.json({
    user: c.get('user'),
    settings,
    serverNow: new Date().toISOString(),
  });
});
