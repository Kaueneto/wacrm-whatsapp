export interface PortfolioRunStatus {
  id?: string;
  state: string;
  started_at?: string;
  expires_at?: string;
  finished_at?: string | null;
  error?: string | null;
  prepared?: number;
  total_contracts?: number | null;
  origin?: 'manual' | 'unrecorded';
  phase?: SyncPhase | null;
  attempts?: number;
  heartbeat_at?: string | null;
  last_progress_at?: string | null;
  processing_started_at?: string | null;
  metrics?: SyncMetrics;
  available_at?: string;
}

export const syncPhases = {
  queued: 'Na fila da importação',
  retrying: 'Aguardando nova tentativa',
  validating: 'Validando a configuração',
  reading: 'Lendo a posição anterior',
  discovering: 'Localizando contratos no UAU',
  reconciling: 'Conferindo contratos no UAU',
  calculating: 'Atualizando valores das parcelas',
  attendances: 'Atualizando o histórico de atendimentos dos clientes',
  applying: 'Aplicando o lote completo',
  completed: 'Importação concluída',
  failed: 'Importação interrompida',
} as const;
export type SyncPhase = keyof typeof syncPhases;
export type SyncMetrics = Partial<
  Record<
    | 'historyMs'
    | 'discoveryMs'
    | 'reconciliationMs'
    | 'financialMs'
    | 'attendanceMs'
    | 'writeMs'
    | 'applyMs',
    number
  >
>;

export function portfolioSyncPending(run: PortfolioRunStatus | null) {
  return ['queued', 'running'].includes(portfolioRunStatus(run)?.state ?? '');
}

/** An expired lease cannot publish its staged data or count as a running job. */
export function portfolioRunStatus<T extends PortfolioRunStatus>(
  run: T | null,
  now = Date.now()
): T | null {
  if (
    run?.state !== 'running' ||
    !run.expires_at ||
    Date.parse(run.expires_at) > now
  )
    return run;
  if (run.origin === 'manual' && (run.attempts ?? 0) < 3)
    return {
      ...run,
      state: 'queued',
      phase: 'retrying',
      error:
        'O processador interrompeu a tentativa anterior. A fila aguarda uma nova tentativa na VPS; a carteira anterior foi preservada.',
    };
  return {
    ...run,
    state: 'failed',
    error:
      'A importação foi interrompida ou expirou. A carteira anterior foi preservada. Você pode iniciar novamente.',
  };
}
