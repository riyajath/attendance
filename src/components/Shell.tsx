import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { STALE_QUEUE_MS } from '../../shared/constants';
import { useAuth } from '../lib/auth-context';
import { db } from '../lib/db';
import { Modal } from './Modal';

const NAV_ITEMS = [
  { to: '/', label: 'Attendance', end: true },
  { to: '/employees', label: 'Employees', end: false },
  { to: '/holidays', label: 'Holidays', end: false },
  { to: '/reports', label: 'Reports', end: false },
  { to: '/export', label: 'Export', end: false },
];

export function Shell() {
  const {
    user,
    isOnline,
    sessionExpired,
    syncing,
    otherUserPendingCount,
    signOut,
    triggerSync,
    dismissOtherUserNotice,
  } = useAuth();

  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  const [showRejectedModal, setShowRejectedModal] = useState(false);

  const pendingRows = useLiveQuery(
    () => (user ? db.pendingQueue.where('user_id').equals(user.id).toArray() : []),
    [user?.id],
    [],
  );
  const rejectedRows = useLiveQuery(
    () => (user ? db.rejectedQueue.where('user_id').equals(user.id).toArray() : []),
    [user?.id],
    [],
  );
  const employees = useLiveQuery(() => db.employees.toArray(), [], []);
  const employeeNameMap = new Map(employees.map((e) => [e.employee_code, e.name ?? 'Employee']));

  const pendingCount = pendingRows.length;
  const hasStalePending = pendingRows.some(
    (p) => Date.now() - Date.parse(p.queued_at) > STALE_QUEUE_MS,
  );

  const handleSignOutClick = () => {
    if (pendingCount > 0) {
      setShowSignOutConfirm(true);
    } else {
      void signOut();
    }
  };

  const dismissRejected = async (id: string) => {
    await db.rejectedQueue.delete(id);
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span>CTD-TVL</span>
        </div>

        <nav className="topbar-nav" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => (isActive ? 'active' : '')}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="topbar-actions">
          {pendingCount > 0 && (
            <button
              type="button"
              className="pill pill-pending"
              onClick={() => void triggerSync()}
              disabled={!isOnline || syncing}
              aria-label={`${pendingCount} pending changes. Click to sync.`}
            >
              {syncing ? 'Syncing…' : `Pending: ${pendingCount}`}
            </button>
          )}
          <span
            className={`pill ${isOnline ? 'pill-online' : 'pill-offline'}`}
            aria-live="polite"
          >
            {isOnline ? 'Online' : 'Offline'}
          </span>
          <button
            type="button"
            className="user-menu-btn"
            onClick={handleSignOutClick}
            title={`Signed in as ${user?.username ?? ''}`}
          >
            {user?.username} · Sign out
          </button>
        </div>
      </header>

      <main className="main-content">
        {sessionExpired && (
          <div className="banner banner-danger" role="alert">
            <span>
              Your session has expired. You can keep viewing and marking offline; sign in again when online to sync.
            </span>
            {isOnline && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void signOut()}
              >
                Sign in again
              </button>
            )}
          </div>
        )}

        {otherUserPendingCount > 0 && (
          <div className="banner banner-warn" role="alert">
            <span>
              {otherUserPendingCount} unsent change(s) on this device belong to another USER. They will be kept safe and sent only when that USER signs in.
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={dismissOtherUserNotice}
            >
              Dismiss
            </button>
          </div>
        )}

        {hasStalePending && (
          <div className="banner banner-warn" role="alert">
            <span>
              Some changes have been waiting to sync for more than 24 hours. Connect to the internet to sync.
            </span>
            {isOnline && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => void triggerSync()}
                disabled={syncing}
              >
                Retry sync
              </button>
            )}
          </div>
        )}

        {rejectedRows.length > 0 && (
          <div className="banner banner-danger" role="alert">
            <span>
              {rejectedRows.length} change(s) were rejected by the server and need review.
            </span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setShowRejectedModal(true)}
            >
              View rejected
            </button>
          </div>
        )}

        <Outlet />
      </main>

      <nav className="bottom-nav" aria-label="Bottom navigation">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => (isActive ? 'active' : '')}
          >
            {item.label}
          </NavLink>
        ))}
      </nav>

      {showSignOutConfirm && (
        <Modal
          title="Unsent Changes"
          onClose={() => setShowSignOutConfirm(false)}
          footer={
            <>
              <button
                type="button"
                className="btn"
                onClick={() => setShowSignOutConfirm(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setShowSignOutConfirm(false);
                  void signOut();
                }}
              >
                Sign out and keep changes
              </button>
            </>
          }
        >
          <p>
            You have <strong>{pendingCount}</strong> unsent change(s). They will stay saved on this device and will be sent after you sign in again.
          </p>
        </Modal>
      )}

      {showRejectedModal && (
        <Modal
          title="Rejected Changes"
          onClose={() => setShowRejectedModal(false)}
          footer={
            <button
              type="button"
              className="btn"
              onClick={() => setShowRejectedModal(false)}
            >
              Close
            </button>
          }
        >
          <div className="history-list">
            {rejectedRows.map((r) => (
              <div className="history-item" key={r.client_mutation_id}>
                <div>
                  <strong>{employeeNameMap.get(r.employee_code) ?? 'Employee'}</strong> · {r.work_date}
                  {r.status_code ? ` · ${r.status_code}` : ''}
                </div>
                <div style={{ color: 'var(--danger-ink)', marginTop: 2 }}>
                  {r.message}
                </div>
                <div style={{ marginTop: 6 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void dismissRejected(r.client_mutation_id)}
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
