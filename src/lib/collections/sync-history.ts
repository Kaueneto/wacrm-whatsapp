export const SYNC_HISTORY_PAGE_SIZE = 20;
import type { SyncPhase, SyncMetrics } from './run-status';

export interface SyncAttempt {
  attempt: number;
  state: 'succeeded' | 'failed' | 'interrupted';
  startedAt: string | null;
  finishedAt: string;
  phase: SyncPhase | null;
  prepared: number;
  error: string | null;
  metrics: SyncMetrics;
}

export interface SyncHistoryRow {
  id: string;
  origin: 'scheduled' | 'unrecorded' | 'manual';
  scheduled_for: string | null;
  started_at: string;
  finished_at: string | null;
  state:
    'queued' | 'running' | 'succeeded' | 'failed' | 'skipped' | 'interrupted';
  total_contracts: number | null;
  error: string | null;
  phase?: SyncPhase | null;
  attempts?: number;
  attempt_log?: SyncAttempt[];
  prepared_contracts?: number;
}

export interface SyncHistoryResponse {
  executions: SyncHistoryRow[];
  hasMore: boolean;
  nextAt: string | null;
  scheduleError: string | null;
}

export const syncHistoryStates: Record<
  SyncHistoryRow['state'],
  { label: string; color: string }
> = {
  queued: {
    label: 'Na fila',
    color: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
  },
  running: {
    label: 'Em andamento',
    color: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
  },
  succeeded: {
    label: 'Concluída',
    color: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
  failed: {
    label: 'Falhou',
    color: 'bg-red-500/10 text-red-700 dark:text-red-300',
  },
  skipped: { label: 'Não executada', color: 'bg-muted text-muted-foreground' },
  interrupted: {
    label: 'Interrompida',
    color: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
};

/** Database versions may introduce states before every browser has updated. */
export function syncHistoryStatus(state: string | null | undefined) {
  if (state && Object.hasOwn(syncHistoryStates, state))
    return syncHistoryStates[state as SyncHistoryRow['state']];
  return {
    label: 'Estado não reconhecido',
    color: 'bg-muted text-muted-foreground',
  };
}

export function formatSyncHistoryDate(
  value: string | null | undefined,
  timezone: string
) {
  if (!value || !Number.isFinite(Date.parse(value))) return '—';
  const options: Intl.DateTimeFormatOptions = {
    dateStyle: 'short',
    timeStyle: 'medium',
    timeZone: timezone,
  };
  try {
    return new Intl.DateTimeFormat('pt-BR', options).format(new Date(value));
  } catch {
    return new Intl.DateTimeFormat('pt-BR', {
      ...options,
      timeZone: 'America/Sao_Paulo',
    }).format(new Date(value));
  }
}
