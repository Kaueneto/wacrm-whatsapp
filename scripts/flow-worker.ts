import { loadEnvFile } from 'node:process';
import { createClient } from '@supabase/supabase-js';
try {
  loadEnvFile('.env.local');
} catch {
  /* Hosted processes supply their environment. */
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
  if (process.argv.includes('--check')) {
    const routing = await db.rpc('support_queue_ready');
    if (routing.error || routing.data !== true)
      throw new Error(
        'Fila de atendimento indisponível. Confira as migrations 104 e 120.'
      );
    const check = await db.rpc('claim_flow_inactivity', { p_limit: 0 });
    if (check.error)
      throw new Error('Processador indisponível. Confira a migration 113.');
    console.log('Estrutura dos fluxos validada. Nenhuma ação processada.');
    return;
  }
  const { processFlowInactivityTick } =
    await import('../src/lib/flows/inactivity-worker');
  let stopping = false;
  process.on('SIGINT', () => {
    stopping = true;
  });
  process.on('SIGTERM', () => {
    stopping = true;
  });
  console.log('Processador de inatividade dos fluxos iniciado.');
  let firstCheckCompleted = false;
  while (!stopping) {
    try {
      const result = await processFlowInactivityTick(db);
      if (!firstCheckCompleted) {
        console.log('Verificação inicial de inatividade concluída.');
        firstCheckCompleted = true;
      }
      if (result.claimed) console.log(JSON.stringify(result));
    } catch {
      console.error(
        'Falha na verificação de inatividade; nova consulta em seguida.'
      );
    }
    for (let i = 0; i < 15 && !stopping; i++)
      await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}
main().catch((error) => {
  console.error(
    error instanceof Error ? error.message : 'Falha ao iniciar processador.'
  );
  process.exitCode = 1;
});
