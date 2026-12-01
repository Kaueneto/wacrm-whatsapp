import type { UauAttendance } from '@/lib/uau/finance-types';

export interface CustomerAttendanceCategory {
  key: string;
  label: string;
}
export type AttendanceScope = 'open' | 'closed' | 'all';
export interface SavedCustomerAttendances {
  all: CustomerAttendanceCategory[];
  open: CustomerAttendanceCategory[];
  closed: CustomerAttendanceCategory[];
}
export function attendanceState(
  attendance: UauAttendance
): 'open' | 'closed' | 'unknown' {
  if (attendance.closedAt) return 'closed';
  return attendance.statusCode === 0 ? 'open' : 'unknown';
}
export function attendanceCategoryGroups(
  attendances: UauAttendance[]
): SavedCustomerAttendances {
  return {
    all: customerAttendanceCategories(attendances),
    open: customerAttendanceCategories(
      attendances.filter((item) => attendanceState(item) === 'open')
    ),
    closed: customerAttendanceCategories(
      attendances.filter((item) => attendanceState(item) === 'closed')
    ),
  };
}
// null means lookup failed; undefined means not yet loaded or no customer ID.
export type CustomerAttendanceCategories = Record<
  number,
  CustomerAttendanceCategory[] | null
>;

export function customerAttendanceCategories(
  attendances: UauAttendance[]
): CustomerAttendanceCategory[] {
  const categories = new Map<string, CustomerAttendanceCategory>();
  for (const attendance of attendances) {
    const code = attendance.categoryCode.trim();
    const name = attendance.category.trim();
    if (!code && !name) continue;
    const key = code ? `code:${code}` : `name:${name}`;
    const previous = categories.get(key);
    if (!previous || name)
      categories.set(key, { key, label: name || `Categoria ${code}` });
  }
  return [...categories.values()].sort((a, b) =>
    a.label.localeCompare(b.label, 'pt-BR')
  );
}

export function matchesCustomerAttendanceCategory(
  categories: CustomerAttendanceCategory[] | null | undefined,
  selected: string
) {
  return (
    !selected || !!categories?.some((category) => category.key === selected)
  );
}
