import { expect, it } from 'vitest';
import { rankPerformance, type PerformanceMetrics } from './team-performance';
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
