export type EmployeeStatus = 'Active' | 'Inactive' | 'Vacant';

export type AttendanceSource =
  | 'user'
  | 'system_cutoff'
  | 'system_carry_forward'
  | 'system_holiday';

export type HistoryAction =
  | 'set'
  | 'bulk_mark'
  | 'clear'
  | 'cutoff'
  | 'carry_forward'
  | 'holiday_declare'
  | 'holiday_cancel'
  | 'conflict_override';

export interface Office {
  id: number;
  name: string;
  created_at?: string;
}

export interface StatusType {
  code: string;
  full_name: string;
  is_selectable: number;
  auto_carry_forward: number;
  is_hidden: number;
  sort_order: number;
}

export interface Employee {
  employee_code: string;
  sno: number;
  name: string | null;
  designation: string;
  office_id: number;
  status: EmployeeStatus;
  is_retired: number;
  updated_at: string;
}

export interface EmployeeListedPeriod {
  id?: number;
  employee_code: string;
  start_date: string;
  deactivated_date: string | null;
}

export interface Holiday {
  id?: number;
  holiday_date: string;
  office_id: number;
  is_cancelled: number;
  declared_by?: number | null;
  declared_at: string;
  cancelled_by?: number | null;
  cancelled_at?: string | null;
}

export interface AttendanceEntry {
  employee_code: string;
  work_date: string;
  status_code: string;
  source: AttendanceSource;
  set_by: number | null;
  set_by_username?: string | null;
  client_edit_at: string | null;
  server_updated_at: string;
  reason: string | null;
}

export interface EntryHistoryRow {
  id: number;
  employee_code: string;
  work_date: string;
  old_status: string | null;
  old_source: string | null;
  new_status: string | null;
  new_source: string | null;
  changed_by: number | null;
  changed_by_username?: string | null;
  changed_at: string;
  reason: string | null;
  action: HistoryAction;
}

export interface AppSettings {
  timezone: string;
  cutoff_time: string;
  go_live_date: string;
}

export interface AuthUser {
  id: number;
  username: string;
}

export interface BootstrapResponse {
  offices: Office[];
  statusTypes: StatusType[];
  employees: Employee[];
  listedPeriods: EmployeeListedPeriod[];
  holidays: Holiday[];
  attendance: AttendanceEntry[];
  settings: AppSettings;
  serverNow: string;
  userNames: Record<number, string>;
}

export interface SyncMutation {
  clientMutationId: string;
  employeeCode: string;
  workDate: string;
  action: 'set' | 'bulk_mark' | 'clear';
  statusCode?: string;
  reason?: string;
  clientEditAt: string;
  clockOffsetMs: number;
}

export interface SyncResultItem {
  clientMutationId: string;
  status: 'accepted' | 'dropped' | 'rejected';
  code?: string;
  message?: string;
  entry?: AttendanceEntry | null;
}

export interface SyncDelta {
  attendance: AttendanceEntry[];
  holidays: Holiday[];
  employees: Employee[];
  listedPeriods: EmployeeListedPeriod[];
  offices: Office[];
  statusTypes: StatusType[];
  settings: AppSettings;
  userNames: Record<number, string>;
}

export interface SyncResponse {
  serverNow: string;
  results: SyncResultItem[];
  delta: SyncDelta;
}

export interface EmployeeUploadRow {
  rowNumber: number;
  sno: number | string;
  employeeCode: string;
  name: string;
  designation: string;
  office: string;
  status: string;
}

export interface UploadRowError {
  row: number;
  field?: string;
  message: string;
}

export interface ReportRow {
  employee_code: string;
  sno: number;
  name: string | null;
  designation: string;
  office_id: number;
  office_name: string;
  status: EmployeeStatus;
  counts: Record<string, number>;
  working_days_marked: number;
}

export interface ReportResponse {
  rows: ReportRow[];
  totals: Record<string, number> & { working_days_marked: number; employee_count: number };
  statusCodes: string[];
  hasRecords: boolean;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}
