export const SYNC_HISTORY_PAGE_SIZE = 20;

export interface SyncHistoryRow {
  id: string;
  origin: 'scheduled' | 'unrecorded';
  scheduled_for: string | null;
  started_at: string;
  finished_at: string | null;
  state: 'running' | 'succeeded' | 'failed' | 'skipped' | 'interrupted';
  total_contracts: number | null;
  error: string | null;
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
