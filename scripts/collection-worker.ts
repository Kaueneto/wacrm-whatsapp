import { loadEnvFile } from 'node:process';
import { createClient } from '@supabase/supabase-js';
try {
  loadEnvFile('.env.local');
} catch {
  /* Containers supply their environment. */
}

async function main() {
  for (const key of [
    'NEXT_PUBLIC_SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'ENCRYPTION_KEY',
  ])
    if (!process.env[key])
      throw new Error(`Variável obrigatória ausente: ${key}`);
  const db = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
  const history = await db
    .from('collection_sync_execution_history')
    .select('id')
    .limit(0);
  if (history.error)
    throw new Error(
      'Histórico de agendamentos indisponível. Confira a migration 116.'
    );
  const queue = await db
    .from('collection_sync_runs')
    .select(
      'phase,attempts,heartbeat_at,last_progress_at,prepared_contracts,metrics,origin,available_at'
    )
    .limit(0);
  if (queue.error)
    throw new Error(
      'Fila de importação manual indisponível. Confira a migration 122.'
    );
  if (process.argv.includes('--check')) {
    const { error } = await db
      .from('collection_portfolio_settings')
      .select('schedule_next_at')
      .limit(0);
    if (error)
      throw new Error('Agendamento indisponível. Confira a migration 110.');
    console.log(
      'Estrutura do agendamento validada. Nenhuma importação executada.'
    );
    return;
  }
  const { processCollectionScheduleTick } =
    await import('../src/lib/collections/schedule-worker');
  const { processQueuedPortfolioSync } =
    await import('../src/lib/collections/sync-queue');
  let manualFirst = true;
  let stopping = false;
  process.on('SIGINT', () => {
    stopping = true;
  });
  process.on('SIGTERM', () => {
    stopping = true;
  });
  console.log('Worker de sincronização UAU iniciado.');
  while (!stopping) {
    try {
      const first = manualFirst
        ? processQueuedPortfolioSync
        : processCollectionScheduleTick;
      const second = manualFirst
        ? processCollectionScheduleTick
        : processQueuedPortfolioSync;
      if (!(await first(db)) && !stopping) await second(db);
      manualFirst = !manualFirst;
    } catch (error) {
      console.error(
        '[collection-schedule]',
        error instanceof Error ? error.message : 'Falha na sincronização.'
      );
    }
    for (let i = 0; i < 10 && !stopping; i++)
      await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}
main().catch((error) => {
  console.error(
    error instanceof Error ? error.message : 'Falha ao iniciar worker.'
  );
  process.exitCode = 1;
});
