import { describe, expect, it } from 'vitest';
import { portfolioRunStatus, portfolioSyncPending } from './run-status';
describe('portfolio import status', () => {
  const now = Date.parse('2026-11-27T12:00:00Z');
  it('keeps queued manual work pending even if its creation timestamp is old', () => {
    const run = { state: 'queued', expires_at: '2026-11-26T00:00:00Z' };
    expect(portfolioRunStatus(run, now)).toBe(run);
    expect(portfolioSyncPending(run)).toBe(true);
  });
  it('reports worker recovery for an expired manual lease but stops after its third attempt', () => {
    const run = {
      state: 'running',
      origin: 'manual' as const,
      attempts: 1,
      expires_at: '2026-11-27T11:59:00Z',
    };
    expect(portfolioRunStatus(run, now)).toMatchObject({
      state: 'queued',
      phase: 'retrying',
    });
    expect(portfolioRunStatus({ ...run, attempts: 3 }, now)).toMatchObject({
      state: 'failed',
    });
  });
  it('stops reporting an expired lease as importing', () => {
    const run = {
      id: 'previous',
      state: 'running',
      expires_at: '2026-11-27T11:59:59Z',
      prepared: 331,
    };
    expect(portfolioRunStatus(run, now)).toMatchObject({
      state: 'failed',
      prepared: 331,
      error: expect.stringContaining('expirou'),
    });
    expect(run.state).toBe('running');
  });
  it('keeps a live run and its progress unchanged', () => {
    const run = {
      state: 'running',
      expires_at: '2026-11-27T12:01:00Z',
      prepared: 100,
      total_contracts: 213,
    };
    expect(portfolioRunStatus(run, now)).toBe(run);
  });
  it('preserves completed results and does not invent an execution', () => {
    const run = { state: 'succeeded', expires_at: '2026-11-27T11:00:00Z' };
    expect(portfolioRunStatus(run, now)).toBe(run);
    expect(portfolioRunStatus(null, now)).toBeNull();
  });
});
