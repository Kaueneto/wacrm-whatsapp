import { describe, expect, it } from 'vitest';
import {
  customerAttendanceCategories,
  matchesCustomerAttendanceCategory,
  attendanceCategoryGroups,
  attendanceState,
} from './attendance-categories';
import type { UauAttendance } from '@/lib/uau/finance-types';

const record = (categoryCode: string, category: string): UauAttendance => ({
  id: 1,
  categoryCode,
  category,
  description: 'Private history',
  createdAt: '2026-11-30T10:00:00-03:00',
  closedAt: null,
  statusCode: 0,
});
describe('customer attendance categories', () => {
  it('separates open, closed and unknown states without guessing that a missing closure is open', () => {
    const open = record('001', 'Negociação');
    const closed = {
      ...record('002', 'Concluído'),
      closedAt: '2026-11-30T12:00:00-03:00',
    };
    const unknown = { ...record('003', 'Revisão'), statusCode: 9 };
    const groups = attendanceCategoryGroups([open, closed, unknown]);
    expect(groups.open.map((c) => c.key)).toEqual(['code:001']);
    expect(groups.closed.map((c) => c.key)).toEqual(['code:002']);
    expect(groups.all).toHaveLength(3);
    expect(attendanceState(unknown)).toBe('unknown');
    expect(attendanceState({ ...unknown, statusCode: null })).toBe('unknown');
    expect(attendanceState(closed)).toBe('closed');
  });
  it('keeps multiple categories without duplicating repeated attendances or discarding leading zeroes', () => {
    expect(
      customerAttendanceCategories([
        record('001', 'Negociação'),
        record('001', 'Negociação'),
        record('1', 'Financeiro'),
        record('', ''),
      ])
    ).toEqual([
      { key: 'code:1', label: 'Financeiro' },
      { key: 'code:001', label: 'Negociação' },
    ]);
  });
  it('includes closed historical attendances and provides labels when only a code or name is available', () => {
    expect(
      customerAttendanceCategories([
        { ...record('01', ''), closedAt: '2026-11-30T11:00:00-03:00' },
        record('', 'Jurídico'),
        record('01', 'Acordo'),
        record('02', ''),
      ])
    ).toEqual([
      { key: 'code:01', label: 'Acordo' },
      { key: 'code:02', label: 'Categoria 02' },
      { key: 'name:Jurídico', label: 'Jurídico' },
    ]);
  });
  it('shows all contracts without a filter, including failed or missing lookups', () => {
    for (const categories of [null, undefined, []])
      expect(matchesCustomerAttendanceCategory(categories, '')).toBe(true);
  });
  it('matches any category of the client, so all of their sales match, but unknown clients do not', () => {
    const categories = customerAttendanceCategories([
      record('001', 'Negociação'),
      record('002', 'Jurídico'),
    ]);
    const sales = [
      { sale: 1, categories },
      { sale: 2, categories },
      { sale: 3, categories: null },
    ];
    expect(
      sales
        .filter((sale) =>
          matchesCustomerAttendanceCategory(sale.categories, 'code:002')
        )
        .map((sale) => sale.sale)
    ).toEqual([1, 2]);
    expect(matchesCustomerAttendanceCategory([], 'code:002')).toBe(false);
  });
});
