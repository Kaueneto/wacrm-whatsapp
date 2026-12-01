import { describe, expect, it } from 'vitest';
import {
  formatSyncHistoryDate,
  syncHistoryStatus,
  syncHistoryStates,
} from './sync-history';

describe('sync history during rolling deployments', () => {
  it('renders a queued manual request without dereferencing an undefined status', () => {
    expect(syncHistoryStatus('queued')).toEqual(
      expect.objectContaining({ label: 'Na fila', color: expect.any(String) })
    );
  });
  it.each([
    'new-worker-state',
    '',
    null,
    undefined,
    'constructor',
    '__proto__',
  ])('keeps the page available for an unsupported state %s', (state) => {
    expect(syncHistoryStatus(state)).toEqual({
      label: 'Estado não reconhecido',
      color: 'bg-muted text-muted-foreground',
    });
  });
  it('preserves all known state labels', () => {
    for (const state of Object.keys(syncHistoryStates))
      expect(syncHistoryStatus(state)).toEqual(
        syncHistoryStates[state as keyof typeof syncHistoryStates]
      );
  });
  it.each([null, undefined, '', 'not-a-date'])(
    'does not crash the history for missing/invalid timestamps %s',
    (value) => {
      expect(formatSyncHistoryDate(value, 'America/Sao_Paulo')).toBe('—');
    }
  );
  it('falls back to Brazilian time for an obsolete or malformed timezone setting', () => {
    expect(
      formatSyncHistoryDate('2026-12-01T02:41:42Z', 'invalid/timezone')
    ).toBe(formatSyncHistoryDate('2026-12-01T02:41:42Z', 'America/Sao_Paulo'));
  });
});
