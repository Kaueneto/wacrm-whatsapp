import { expect, it } from 'vitest';
import {
  performanceValue,
  rankPerformance,
  type PerformanceMetrics,
} from './team-performance';
const row = (
  name: string,
  attended: number,
  medianMinutes: number | null
): PerformanceMetrics & { name: string } => ({
  name,
  attended,
  medianMinutes,
  messages: attended,
  replySamples: medianMinutes === null ? 0 : 1,
  closed: 0,
  closedBy: 0,
});
it('sorts volume descending, shares tied positions, and leaves its input unchanged', () => {
  const rows = [
    row('A', 3, 5),
    row('B', 10, 10),
    row('C', 10, 20),
    row('D', 0, null),
  ];
  expect(
    rankPerformance(rows, 'attended').map((r) => [r.name, r.rank])
  ).toEqual([
    ['B', 1],
    ['C', 1],
    ['A', 3],
    ['D', 4],
  ]);
  expect(rows[0].name).toBe('A');
});
it('sorts lower response times first, including zero, and never ranks missing samples', () => {
  const rows = [
    row('A', 1, null),
    row('B', 1, 5),
    row('C', 1, 0),
    row('D', 1, 5),
    row('E', 0, null),
  ];
  expect(
    rankPerformance(rows, 'medianMinutes').map((r) => [r.name, r.rank])
  ).toEqual([
    ['C', 1],
    ['B', 2],
    ['D', 2],
    ['A', null],
    ['E', null],
  ]);
});
it('supports empty teams and tied zero-activity members', () => {
  expect(rankPerformance([], 'attended')).toEqual([]);
  expect(
    rankPerformance([row('A', 0, null), row('B', 0, null)], 'attended').map(
      (r) => r.rank
    )
  ).toEqual([1, 1]);
});

it('does not give omitted or invalid closure metrics a rank or confuse them with zero', () => {
  const rows = [
    { ...row('Legacy RPC', 10, 5), closedBy: undefined as unknown as number },
    { ...row('Invalid RPC', 5, 5), closedBy: NaN },
    { ...row('No closures', 2, 5), closedBy: 0 },
    { ...row('Closer', 1, 5), closedBy: 3 },
  ];
  expect(
    rankPerformance(rows, 'closedBy').map((r) => [r.name, r.rank])
  ).toEqual([
    ['Closer', 1],
    ['No closures', 2],
    ['Legacy RPC', null],
    ['Invalid RPC', null],
  ]);
});

it.each([
  { value: undefined },
  { value: null },
  { value: NaN },
  { value: Infinity },
  { value: '3' },
])(
  'keeps unavailable or non-numeric API results out of number formatting ($value)',
  ({ value }) => {
    expect(performanceValue(value)).toBeNull();
  }
);

it('preserves a measured zero and fractional response times', () => {
  expect(performanceValue(0)).toBe(0);
  expect(performanceValue(1.25)).toBe(1.25);
});

it.each(['firstResponseMinutes', 'closureMinutes', 'reopenRate'] as const)(
  'ranks lower %s first, preserves measured zero, and excludes missing observations',
  (metric) => {
    const rows = [
      { ...row('Missing', 5, 1), [metric]: null },
      { ...row('Higher', 1, 1), [metric]: 30 },
      { ...row('Zero', 1, 1), [metric]: 0 },
      { ...row('Tied', 1, 1), [metric]: 0 },
      { ...row('Legacy', 20, 1) },
    ];
    expect(rankPerformance(rows, metric).map((r) => [r.name, r.rank])).toEqual([
      ['Zero', 1],
      ['Tied', 1],
      ['Higher', 3],
      ['Missing', null],
      ['Legacy', null],
    ]);
  }
);
