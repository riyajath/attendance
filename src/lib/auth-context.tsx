import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { deriveClientDigest } from '../../shared/crypto';
import type { AppSettings, AuthUser } from '../../shared/types';
import { ApiError, apiFetch, isNetworkError } from './api';
import { db, getCachedSettings, getCachedUser, setMeta } from './db';
import {
  clearSyncRetryTimer,
  downloadBootstrap,
  flushPendingQueue,
  resetSyncBackoff,
} from './sync';

interface AuthContextValue {
  user: AuthUser | null;
  settings: AppSettings | null;
  loading: boolean;
  isOnline: boolean;
  sessionExpired: boolean;
  syncing: boolean;
  otherUserPendingCount: number;
  signIn: (username: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<void>;
  triggerSync: () => Promise<void>;
  dismissOtherUserNotice: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [otherUserPendingCount, setOtherUserPendingCount] = useState(0);

  const checkOtherUserPending = useCallback(async (activeUserId: number) => {
    const count = await db.pendingQueue.where('user_id').notEqual(activeUserId).count();
    setOtherUserPendingCount(count);
  }, []);

  const triggerSync = useCallback(async () => {
    if (!user) return;
    setSyncing(true);
    try {
      const res = await flushPendingQueue(user.id);
      if (res.needsReauth) {
        setSessionExpired(true);
      } else if (!res.offline) {
        setSessionExpired(false);
      }
    } finally {
      setSyncing(false);
    }
  }, [user]);

  const refreshSession = useCallback(async () => {
    const cachedUser = await getCachedUser();
    const cachedSettings = await getCachedSettings();
    if (cachedUser) {
      setUser(cachedUser);
      setSettings(cachedSettings);
      await checkOtherUserPending(cachedUser.id);
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setLoading(false);
      return;
    }

    try {
      const me = await apiFetch<{ user: AuthUser; settings: AppSettings; serverNow: string }>(
        '/api/auth/me',
        { method: 'GET', trackClockOffset: true },
      );
      setUser(me.user);
      setSettings(me.settings);
      setSessionExpired(false);
      await setMeta('cachedUser', me.user);
      await setMeta('settings', me.settings);
      await checkOtherUserPending(me.user.id);
      // Ensure cached data is available if IndexedDB was cleared
      const empCount = await db.employees.count();
      if (empCount === 0) {
        await downloadBootstrap();
      }
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        if (cachedUser) {
          // Session expired while keeping cached offline data & pending queue intact (FR-001, FR-004)
          setSessionExpired(true);
        } else {
          setUser(null);
          setSessionExpired(false);
        }
      } else if (!isNetworkError(err)) {
        // Keep cached session if server temporarily unreachable
      }
    } finally {
      setLoading(false);
    }
  }, [checkOtherUserPending]);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  // Listen for online/offline and visibilitychange to auto-sync (api-contracts.md)
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      resetSyncBackoff();
      if (user) {
        void triggerSync();
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && navigator.onLine && user) {
        void triggerSync();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
      clearSyncRetryTimer();
    };
  }, [user, triggerSync]);

  // Trigger sync on initial mount once authenticated
  useEffect(() => {
    if (user && isOnline && !sessionExpired) {
      void triggerSync();
    }
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const signIn = useCallback(async (username: string, password: string) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new ApiError(0, 'OFFLINE', 'Connection needed to sign in.');
    }

    // Step 1: Challenge for PBKDF2 salt
    const challenge = await apiFetch<{ salt: string; iterations: number }>(
      '/api/auth/challenge',
      {
        method: 'POST',
        body: JSON.stringify({ username }),
      },
    );

    // Step 2: Slow PBKDF2-SHA256 on device (>= 600,000 rounds, CR-013)
    const digest = await deriveClientDigest(password, challenge.salt, challenge.iterations);

    // Step 3: Submit digest; receive HttpOnly cookie session
    const loginResp = await apiFetch<{ user: AuthUser; settings: AppSettings; serverNow: string }>(
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ username, digest }),
        trackClockOffset: true,
      },
    );

    await setMeta('cachedUser', loginResp.user);
    await setMeta('settings', loginResp.settings);
    await setMeta('activeUserId', loginResp.user.id);
    setUser(loginResp.user);
    setSettings(loginResp.settings);
    setSessionExpired(false);

    // Download employee list, declared holidays, and last 30 days of attendance (FR-001)
    await downloadBootstrap();

    // Flush any queued edits belonging strictly to this USER
    await flushPendingQueue(loginResp.user.id);

    // Warn if another USER left unsent changes on this device (FR-004)
    await checkOtherUserPending(loginResp.user.id);
  }, [checkOtherUserPending]);

  const signOut = useCallback(async () => {
    clearSyncRetryTimer();
    try {
      if (typeof navigator === 'undefined' || navigator.onLine) {
        await apiFetch('/api/auth/logout', { method: 'POST' });
      }
    } catch {
      // Ignore network errors on sign out
    }
    // Keep pendingQueue and rejectedQueue intact so unsent changes remain safe (FR-001, FR-004)
    await setMeta('cachedUser', null);
    await setMeta('activeUserId', null);
    setUser(null);
    setSessionExpired(false);
    setOtherUserPendingCount(0);
  }, []);

  const dismissOtherUserNotice = useCallback(() => {
    setOtherUserPendingCount(0);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        settings,
        loading,
        isOnline,
        sessionExpired,
        syncing,
        otherUserPendingCount,
        signIn,
        signOut,
        refreshSession,
        triggerSync,
        dismissOtherUserNotice,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
