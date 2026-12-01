import type { OverviewRange } from './overview';

export interface PerformanceMetrics {
  attended: number;
  messages: number;
  replySamples: number;
  medianMinutes: number | null;
  closed: number;
  closedBy: number;
}
export interface PerformanceMember extends PerformanceMetrics {
  userId: string;
  name: string | null;
  avatarUrl: string | null;
  currentMember: boolean;
}
export interface PerformanceTeam extends PerformanceMetrics {
  id: string;
  name: string;
  department: string;
  unassignedClosures: number;
  members: PerformanceMember[];
}
export interface TeamPerformance {
  days: OverviewRange;
  timeZone: string;
  generatedAt: string;
  periodStart: string;
  userId: string;
  scope: 'member' | 'department' | 'account';
  teams: PerformanceTeam[];
}
export const performanceMetrics = [
  'attended',
  'messages',
  'replySamples',
  'closed',
  'closedBy',
  'medianMinutes',
] as const;
export type PerformanceMetric = (typeof performanceMetrics)[number];

/** Older RPC versions can omit a metric; absence must not become zero or NaN. */
export function performanceValue(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Competition ranking: equal results share a place; missing samples never win. */
export function rankPerformance<T extends PerformanceMetrics>(
  rows: T[],
  metric: PerformanceMetric
) {
  const sorted = [...rows].sort((a, b) => {
    const av = performanceValue(a[metric]),
      bv = performanceValue(b[metric]);
    if (av === null) return bv === null ? 0 : 1;
    if (bv === null) return -1;
    return metric === 'medianMinutes' ? av - bv : bv - av;
  });
  let rank: number | null = null;
  return sorted.map((row, index) => {
    const value = performanceValue(row[metric]);
    if (value === null) rank = null;
    else if (
      index === 0 ||
      value !== performanceValue(sorted[index - 1][metric])
    )
      rank = index + 1;
    return { ...row, rank };
  });
}
