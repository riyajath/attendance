import { useEffect, useState } from 'react';
import type { EntryHistoryRow } from '../../shared/types';
import { apiFetch } from '../lib/api';
import { Modal } from './Modal';

interface HistoryDrawerProps {
  employeeCode: string;
  employeeName: string;
  workDate: string;
  onClose: () => void;
}

const ACTION_LABELS: Record<string, string> = {
  set: 'Updated',
  bulk_mark: 'Mark All Present',
  clear: 'Cleared',
  cutoff: 'Automatic Cutoff',
  carry_forward: 'Carry Forward',
  holiday_declare: 'Holiday Declared',
  holiday_cancel: 'Holiday Cancelled',
  conflict_override: 'Conflict Override',
};

export function HistoryDrawer({
  employeeCode,
  employeeName,
  workDate,
  onClose,
}: HistoryDrawerProps) {
  const [rows, setRows] = useState<EntryHistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!navigator.onLine) {
      setError('Connection needed to view entry history.');
      setLoading(false);
      return;
    }
    apiFetch<{ history: EntryHistoryRow[] }>(
      `/api/attendance/${encodeURIComponent(employeeCode)}/${encodeURIComponent(workDate)}/history`,
    )
      .then((res) => {
        if (active) setRows(res.history);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load history.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [employeeCode, workDate]);

  return (
    <Modal title={`History — ${employeeName}`} onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>
        {employeeCode} · {workDate}
      </p>

      {loading && <p>Loading history…</p>}
      {error && <div className="banner banner-warn">{error}</div>}
      {!loading && !error && rows.length === 0 && (
        <div className="empty-state">No records</div>
      )}
      {!loading && !error && rows.length > 0 && (
        <div className="history-list">
          {rows.map((h) => (
            <div className="history-item" key={h.id}>
              <div>
                <strong>{ACTION_LABELS[h.action] ?? h.action}:</strong>{' '}
                <span>{h.old_status ?? 'Not Marked'}</span> →{' '}
                <strong>{h.new_status ?? 'Not Marked'}</strong>
              </div>
              <div className="muted">
                By: {h.changed_by_username ?? 'System'} ·{' '}
                {new Date(h.changed_at).toLocaleString()}
              </div>
              {h.reason && (
                <div style={{ marginTop: 4 }}>
                  Reason: <em>{h.reason}</em>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
