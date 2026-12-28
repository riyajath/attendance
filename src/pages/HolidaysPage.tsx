import { useMemo, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { getLocalToday, isWeekend } from '../../shared/date';
import { isHolidayForOffice } from '../../shared/eligibility';
import type { Holiday } from '../../shared/types';
import { Modal } from '../components/Modal';
import { ApiError, apiFetch } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { db } from '../lib/db';
import { downloadBootstrap } from '../lib/sync';

export function HolidaysPage() {
  const { settings, isOnline } = useAuth();
  const timezone = settings?.timezone ?? 'Asia/Kolkata';
  const goLiveDate = settings?.go_live_date ?? '2026-01-01';
  const today = useMemo(() => getLocalToday(timezone), [timezone]);

  const offices = useLiveQuery(() => db.offices.orderBy('id').toArray(), [], []);
  const holidays = useLiveQuery(() => db.holidays.toArray(), [], []);

  const [holidayDate, setHolidayDate] = useState(today);
  const [selectedOffices, setSelectedOffices] = useState<number[]>([]);
  const [notice, setNotice] = useState<{ kind: 'success' | 'warn' | 'danger'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [overrideConfirm, setOverrideConfirm] = useState<{
    holidayDate: string;
    officeIds: number[];
    existingUserEntries: number;
  } | null>(null);

  const [cancelConfirm, setCancelConfirm] = useState<{
    holidayDate: string;
    officeIds: number[];
  } | null>(null);

  const officeMap = useMemo(() => new Map(offices.map((o) => [o.id, o.name])), [offices]);

  const activeHolidays = useMemo(() => {
    const grouped = new Map<string, Holiday[]>();
    for (const h of holidays) {
      if (h.is_cancelled === 1) continue;
      const arr = grouped.get(h.holiday_date) ?? [];
      arr.push(h);
      grouped.set(h.holiday_date, arr);
    }
    return [...grouped.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [holidays]);

  const workingWeekends = useMemo(() => {
    const grouped = new Map<string, Holiday[]>();
    for (const h of holidays) {
      if (h.is_cancelled !== 1 || !isWeekend(h.holiday_date)) continue;
      const arr = grouped.get(h.holiday_date) ?? [];
      arr.push(h);
      grouped.set(h.holiday_date, arr);
    }
    return [...grouped.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [holidays]);

  const todayHolidayOfficeIds = useMemo(
    () => offices.filter((o) => isHolidayForOffice(holidays, o.id, today)).map((o) => o.id),
    [offices, holidays, today],
  );
  const isTodayHoliday = todayHolidayOfficeIds.length > 0;

  const selectedDateHolidayOfficeIds = useMemo(() => {
    if (!holidayDate || selectedOffices.length === 0) return [];
    return selectedOffices.filter((id) => isHolidayForOffice(holidays, id, holidayDate));
  }, [holidayDate, selectedOffices, holidays]);

  const toggleOffice = (id: number) => {
    setSelectedOffices((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const selectAllOffices = () => {
    if (selectedOffices.length === offices.length) {
      setSelectedOffices([]);
    } else {
      setSelectedOffices(offices.map((o) => o.id));
    }
  };

  const declareHoliday = async (date: string, officeIds: number[], confirmOverride: boolean) => {
    setSubmitting(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ affected: number; keptUserEntries: number }>('/api/holidays', {
        method: 'POST',
        body: JSON.stringify({ holidayDate: date, officeIds, confirmOverride }),
      });
      await downloadBootstrap();
      setOverrideConfirm(null);
      setNotice({
        kind: 'success',
        text: `Holiday declared for ${date}. ${res.affected} employee(s) set to HOLIDAY` +
          (res.keptUserEntries > 0 ? `; ${res.keptUserEntries} existing USER entry(ies) kept.` : '.'),
      });
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 409 && err.code === 'EXISTING_ENTRIES') {
        const count = Number((err.details as { existingUserEntries?: number })?.existingUserEntries ?? 0);
        setOverrideConfirm({ holidayDate: date, officeIds, existingUserEntries: count });
        return;
      }
      setNotice({
        kind: 'danger',
        text: err instanceof Error ? err.message : 'Unable to declare holiday.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeclareSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      setNotice({ kind: 'warn', text: 'Connection needed to declare a holiday.' });
      return;
    }
    if (selectedOffices.length === 0) {
      setNotice({ kind: 'warn', text: 'Select at least one office.' });
      return;
    }
    await declareHoliday(holidayDate, selectedOffices, false);
  };

  const handleCancelHoliday = async () => {
    if (!cancelConfirm) return;
    if (!isOnline) {
      setCancelConfirm(null);
      setNotice({ kind: 'warn', text: 'Connection needed to cancel a holiday.' });
      return;
    }
    setSubmitting(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ restored: number }>('/api/holidays/cancel', {
        method: 'POST',
        body: JSON.stringify(cancelConfirm),
      });
      await downloadBootstrap();
      setCancelConfirm(null);
      setNotice({
        kind: 'success',
        text: `Holiday revoked (marked as working day). Restored ${res.restored} employee entry(ies).`,
      });
    } catch (err: unknown) {
      setCancelConfirm(null);
      setNotice({
        kind: 'danger',
        text: err instanceof Error ? err.message : 'Unable to revoke holiday.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <h1 className="page-title">Holidays</h1>
        <button
          type="button"
          className={`btn ${isTodayHoliday ? 'btn-primary' : ''}`}
          disabled={!isTodayHoliday || submitting}
          title={
            isTodayHoliday
              ? `Revoke holiday on ${today} to allow attendance marking`
              : `${today} is not a holiday`
          }
          onClick={() => {
            if (!isOnline) {
              setNotice({ kind: 'warn', text: 'Connection needed to revoke a holiday.' });
              return;
            }
            setCancelConfirm({
              holidayDate: today,
              officeIds: todayHolidayOfficeIds,
            });
          }}
        >
          Revoke Today&apos;s Holiday
        </button>
      </div>

      <div className="banner banner-info">
        Attendance is locked on Saturdays, Sundays, and declared holidays. Use Revoke Holiday to turn any default weekend or declared holiday into a working day.
      </div>

      {!isOnline && (
        <div className="banner banner-warn">
          Viewing cached holidays. Connection needed to declare or cancel holidays.
        </div>
      )}

      {notice && (
        <div className={`banner banner-${notice.kind}`} role="alert">
          <span>{notice.text}</span>
          <button type="button" className="btn btn-sm" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className="card">
        <h2 style={{ margin: '0 0 10px', fontSize: 16 }}>Declare Holiday</h2>
        <form onSubmit={(e) => void handleDeclareSubmit(e)}>
          <div className="field" style={{ maxWidth: 260, marginBottom: 10 }}>
            <label htmlFor="hol-date">Holiday Date</label>
            <input
              id="hol-date"
              type="date"
              className="input"
              min={goLiveDate}
              value={holidayDate}
              onChange={(e) => setHolidayDate(e.target.value)}
              required
            />
          </div>

          <div style={{ marginBottom: 12 }}>
            <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 4 }}>Offices</div>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={offices.length > 0 && selectedOffices.length === offices.length}
                onChange={selectAllOffices}
              />
              <strong>All offices</strong>
            </label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px' }}>
              {offices.map((o) => (
                <label className="checkbox-row" key={o.id}>
                  <input
                    type="checkbox"
                    checked={selectedOffices.includes(o.id)}
                    onChange={() => toggleOffice(o.id)}
                  />
                  <span>{o.name}</span>
                </label>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Saving…' : 'Declare Holiday'}
            </button>
            <button
              type="button"
              className={`btn ${selectedDateHolidayOfficeIds.length > 0 ? 'btn-danger' : ''}`}
              disabled={selectedDateHolidayOfficeIds.length === 0 || submitting}
              onClick={() => {
                if (!isOnline) {
                  setNotice({ kind: 'warn', text: 'Connection needed to revoke a holiday.' });
                  return;
                }
                setCancelConfirm({
                  holidayDate,
                  officeIds: selectedDateHolidayOfficeIds,
                });
              }}
            >
              Revoke Holiday
            </button>
          </div>
        </form>
      </div>

      <h2 className="office-group-title">Declared Holidays</h2>
      {activeHolidays.length === 0 ? (
        <div className="card empty-state">No records</div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Offices</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {activeHolidays.map(([date, list]) => (
                <tr key={date}>
                  <td>
                    <strong>{date}</strong>
                  </td>
                  <td>{list.map((h) => officeMap.get(h.office_id) ?? `Office ${h.office_id}`).join(', ')}</td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => {
                        if (!isOnline) {
                          setNotice({ kind: 'warn', text: 'Connection needed to revoke a holiday.' });
                          return;
                        }
                        setCancelConfirm({
                          holidayDate: date,
                          officeIds: list.map((h) => h.office_id),
                        });
                      }}
                    >
                      Revoke holiday
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 className="office-group-title">Working Weekends (Revoked Default Holidays)</h2>
      {workingWeekends.length === 0 ? (
        <div className="card empty-state">No records</div>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Offices</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {workingWeekends.map(([date, list]) => (
                <tr key={date}>
                  <td>
                    <strong>{date}</strong>
                  </td>
                  <td>{list.map((h) => officeMap.get(h.office_id) ?? `Office ${h.office_id}`).join(', ')}</td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={submitting}
                      onClick={() => {
                        if (!isOnline) {
                          setNotice({ kind: 'warn', text: 'Connection needed to restore a holiday.' });
                          return;
                        }
                        void declareHoliday(
                          date,
                          list.map((h) => h.office_id),
                          false,
                        );
                      }}
                    >
                      Restore holiday
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {overrideConfirm && (
        <Modal
          title="Existing Entries Found"
          onClose={() => setOverrideConfirm(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setOverrideConfirm(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={submitting}
                onClick={() =>
                  void declareHoliday(
                    overrideConfirm.holidayDate,
                    overrideConfirm.officeIds,
                    true,
                  )
                }
              >
                Declare anyway
              </button>
            </>
          }
        >
          <p>
            <strong>{overrideConfirm.existingUserEntries}</strong> employee(s) already have entries marked by a USER on{' '}
            <strong>{overrideConfirm.holidayDate}</strong>.
          </p>
          <p className="muted">
            Those USER entries will be kept intact. Remaining eligible employees will be set to HOLIDAY.
          </p>
        </Modal>
      )}

      {cancelConfirm && (
        <Modal
          title="Revoke Holiday"
          onClose={() => setCancelConfirm(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setCancelConfirm(null)}>
                Keep holiday
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={submitting}
                onClick={() => void handleCancelHoliday()}
              >
                Confirm revoke
              </button>
            </>
          }
        >
          <p>
            Revoke the holiday on <strong>{cancelConfirm.holidayDate}</strong> and mark it as a working day?
          </p>
          <p className="muted">
            Offices:{' '}
            <strong>
              {cancelConfirm.officeIds
                .map((id) => officeMap.get(id) ?? `Office ${id}`)
                .join(', ')}
            </strong>
          </p>
          <p className="muted">
            Attendance marking will unlock for these offices. Each system HOLIDAY entry will be restored to its prior value (or today&apos;s cutoff default); USER entries remain unchanged.
          </p>
        </Modal>
      )}
    </div>
  );
}
