import { useState } from 'react';
import type { StatusType } from '../../shared/types';
import { Modal } from './Modal';

interface StatusPickerProps {
  employeeLabel: string;
  workDate: string;
  currentStatus: string | null;
  selectableStatuses: StatusType[];
  onSelect: (statusCode: string, reason: string) => void;
  onClear: (reason: string) => void;
  onClose: () => void;
}

export function StatusPicker({
  employeeLabel,
  workDate,
  currentStatus,
  selectableStatuses,
  onSelect,
  onClear,
  onClose,
}: StatusPickerProps) {
  const [reason, setReason] = useState('');

  return (
    <Modal
      title={employeeLabel}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              onClear(reason);
              onClose();
            }}
          >
            Clear
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
        </>
      }
    >
      <p className="muted" style={{ marginTop: 0 }}>
        Date: <strong>{workDate}</strong>
        {currentStatus ? ` · Current: ${currentStatus}` : ' · Not Marked'}
      </p>

      <div className="field" style={{ marginBottom: 12 }}>
        <label htmlFor="edit-reason">Reason (optional)</label>
        <input
          id="edit-reason"
          className="input"
          type="text"
          maxLength={300}
          placeholder="Optional note for history"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </div>

      <div className="status-grid" role="group" aria-label="Select status">
        {selectableStatuses.map((s) => (
          <button
            key={s.code}
            type="button"
            className={`status-option ${currentStatus === s.code ? 'selected' : ''}`}
            onClick={() => {
              onSelect(s.code, reason);
              onClose();
            }}
          >
            <strong>{s.code}</strong>
            <span>{s.full_name}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
