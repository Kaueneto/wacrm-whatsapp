import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/lib/ai/admin-client';
import { getUauConnectionRevision } from '@/lib/uau/connection-store';
import { UauError } from '@/lib/uau/client';
import { createPortfolioPlan } from './query-plan';
import { loadPortfolioSetup, executePortfolioSync, type SyncRun } from './sync';
import { failPortfolioSync } from './sync-progress';

/** Enqueue only: no request to the ERP is made in the HTTP request. */
export async function enqueuePortfolioSync(accountId: string, userId: string) {
  const db = supabaseAdmin();
  const settings = await loadPortfolioSetup(db, accountId);
  if (
    !settings.setup.queries.open.id ||
    !settings.setup.queries.reconciliation.id
  )
    throw new UauError(
      'Informe os códigos das duas consultas antes de importar.',
      422
    );
  const revision = await getUauConnectionRevision(accountId);
  if (!revision)
    throw new UauError('Configure a conexão com o UAU antes de importar.', 409);
  const { data, error } = await db.rpc('queue_collection_sync', {
    p_account: accountId,
    p_revision: revision,
    p_settings_updated_at: settings.updatedAt,
    p_user: userId,
  });
  if (error)
    throw new UauError(
      error.code === 'P0001'
        ? error.message
        : 'Não foi possível enfileirar a importação. Verifique o serviço de sincronização.',
      error.code === 'P0001' ? 409 : 503
    );
  const run = (Array.isArray(data) ? data[0] : data) as SyncRun | undefined;
  if (
    !run?.id ||
    run.account_id !== accountId ||
    !['queued', 'running'].includes(run.state)
  )
    throw new UauError(
      'O banco não confirmou a entrada da importação na fila.',
      503
    );
  return { id: run.id, state: run.state };
}

export async function processQueuedPortfolioSync(
  db: SupabaseClient
): Promise<boolean> {
  const { data, error } = await db.rpc('claim_collection_sync');
  if (error)
    throw new Error(
      'Não foi possível reservar a importação da fila. Confira a migration 122.'
    );
  const run = (data as SyncRun[] | null)?.[0];
  if (!run) return false;
  try {
    const settings = await loadPortfolioSetup(db, run.account_id);
    if (settings.updatedAt !== run.settings_updated_at)
      throw new UauError(
        'A configuração mudou depois de enfileirar a importação. Solicite uma nova importação.',
        409
      );
    if (
      (await getUauConnectionRevision(run.account_id)) !== run.source_revision
    )
      throw new UauError(
        'A conexão UAU mudou depois de enfileirar a importação. Solicite uma nova importação.',
        409
      );
    const plan = await createPortfolioPlan(run.account_id, settings.setup);
    if (plan.revision !== run.source_revision)
      throw new UauError(
        'A conexão UAU mudou antes de iniciar a importação.',
        409
      );
    await executePortfolioSync({ run, setup: settings.setup, plan });
  } catch (failure) {
    // Idempotent if executePortfolioSync already recorded a failure/retry.
    await failPortfolioSync(db, run, failure);
    console.error(
      '[collection-sync-worker]',
      failure instanceof UauError
        ? failure.message
        : 'Falha ao executar a importação da fila.'
    );
  }
  return true;
}
