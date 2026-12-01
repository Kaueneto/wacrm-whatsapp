import type { SupabaseClient } from '@supabase/supabase-js';
import { UauError } from '@/lib/uau/client';
import type { SyncPhase, SyncMetrics } from './run-status';
type Lease = { id: string; lease_token: string };

/** Heartbeats preserve ownership; only phase changes and staged rows mark progress. */
export function createSyncProgress(db: SupabaseClient, run: Lease) {
  const metrics: SyncMetrics = {};
  let lost: UauError | null = null;
  let failures = 0;
  let heartbeat: Promise<void> | null = null;
  const assertOwned = () => {
    if (lost) throw lost;
  };
  const timer = setInterval(() => {
    if (heartbeat || lost) return;
    heartbeat = (async () => {
      try {
        const { data, error } = await db.rpc('progress_collection_sync', {
          p_run: run.id,
          p_token: run.lease_token,
        });
        if (error || data !== true) {
          failures++;
          if (error?.code === 'P0001' || failures >= 3)
            lost = new UauError(
              'O processador perdeu a reserva da importação. A carteira anterior foi preservada.',
              409
            );
        } else failures = 0;
      } catch {
        if (++failures >= 3)
          lost = new UauError(
            'Não foi possível renovar a reserva da importação.',
            503
          );
      }
    })().finally(() => {
      heartbeat = null;
    });
  }, 20_000);
  timer.unref?.();
  return {
    metrics,
    assertOwned,
    async phase(phase: SyncPhase, total?: number) {
      assertOwned();
      const { data, error } = await db.rpc('progress_collection_sync', {
        p_run: run.id,
        p_token: run.lease_token,
        p_phase: phase,
        ...(total === undefined ? {} : { p_total: total }),
        p_metrics: metrics,
      });
      if (error || data !== true)
        throw new UauError(
          error?.code === 'P0001'
            ? 'A sincronização perdeu a validade.'
            : 'Não foi possível registrar o progresso da importação.',
          error?.code === 'P0001' ? 409 : 503
        );
      failures = 0;
    },
    async measure<T>(
      metric: keyof SyncMetrics,
      operation: () => Promise<T>
    ): Promise<T> {
      assertOwned();
      const started = performance.now();
      try {
        return await operation();
      } finally {
        metrics[metric] =
          (metrics[metric] ?? 0) + Math.round(performance.now() - started);
      }
    },
    async stop() {
      clearInterval(timer);
      await heartbeat;
    },
  };
}

export async function failPortfolioSync(
  db: SupabaseClient,
  run: Lease,
  error: unknown,
  metrics: SyncMetrics = {}
) {
  try {
    const result = await db.rpc('fail_collection_sync', {
      p_run: run.id,
      p_token: run.lease_token,
      p_error:
        error instanceof UauError
          ? error.message
          : 'Falha ao processar a carteira. A posição anterior foi preservada.',
      p_retryable: error instanceof UauError && error.status >= 500,
      p_metrics: metrics,
    });
    if (result.error)
      console.error(
        '[collection-sync] Não foi possível registrar a falha; a reserva será recuperada pelo worker.'
      );
  } catch {
    console.error(
      '[collection-sync] Falha de comunicação ao registrar o resultado; o worker verificará a reserva.'
    );
  }
}
