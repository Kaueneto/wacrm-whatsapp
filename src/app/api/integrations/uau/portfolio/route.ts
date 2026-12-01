import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { getUauConnectionRevision } from '@/lib/uau/connection-store';
import {
  loadPortfolioSetup,
  readPortfolioCards,
  projectInScope,
} from '@/lib/collections/sync';
import { UauError } from '@/lib/uau/client';
import { supabaseAdmin } from '@/lib/ai/admin-client';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import {
  portfolioRunStatus,
  type PortfolioRunStatus,
} from '@/lib/collections/run-status';
import { enqueuePortfolioSync } from '@/lib/collections/sync-queue';
const headers = { 'Cache-Control': 'no-store' };
export const runtime = 'nodejs';
function failed(error: unknown) {
  return error instanceof UauError
    ? Response.json({ error: error.message }, { status: error.status, headers })
    : toErrorResponse(error);
}
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin');
    const revision = await getUauConnectionRevision(accountId);
    if (!revision)
      return Response.json({ contracts: [], run: null }, { headers });
    const baseColumns =
      'id,state,started_at,finished_at,expires_at,error,total_contracts';
    const progressColumns =
      'origin,phase,attempts,heartbeat_at,last_progress_at,prepared_contracts,metrics,available_at,processing_started_at';
    const readLatestRun = (columns: string) =>
      supabase
        .from('collection_sync_runs')
        .select(columns)
        .eq('account_id', accountId)
        .eq('source_revision', revision)
        .order('started_at', { ascending: false })
        .limit(1)
        .returns<(PortfolioRunStatus & { prepared_contracts?: number })[]>()
        .maybeSingle();
    let result = await readLatestRun(`${baseColumns},${progressColumns}`);
    // Migration 122 adds progress fields. Keep existing portfolios readable
    // while the application and database are being deployed separately.
    if (
      result.error &&
      ['42703', 'PGRST204'].includes(result.error.code) &&
      progressColumns
        .split(',')
        .some((column) =>
          new RegExp(`\\b${column}\\b`).test(result.error!.message)
        )
    )
      result = await readLatestRun(baseColumns);
    const { data: storedRun, error } = result;
    if (error)
      throw new UauError(
        'Não foi possível ler o histórico de importações.',
        503
      );
    const run = portfolioRunStatus(storedRun);
    let prepared = 0;
    if (run?.state === 'running' && run.phase == null) {
      const staged = await supabaseAdmin()
        .from('collection_sync_records')
        .select('contract_key', { head: true, count: 'exact' })
        .eq('account_id', accountId)
        .eq('run_id', run.id);
      if (!staged.error) prepared = staged.count ?? 0;
    }
    if (new URL(request.url).searchParams.get('status') === '1')
      return Response.json(
        {
          run: run
            ? {
                ...run,
                prepared: run.phase == null ? prepared : run.prepared_contracts,
              }
            : null,
        },
        { headers }
      );
    const settings = await loadPortfolioSetup(supabase, accountId);
    const contracts = await readPortfolioCards(
      supabase,
      accountId,
      revision,
      settings.setup
    );
    return Response.json(
      {
        revision,
        contracts: contracts.filter((c) =>
          projectInScope(settings.setup, c.company, c.work)
        ),
        run: run
          ? {
              ...run,
              prepared: run.phase == null ? prepared : run.prepared_contracts,
            }
          : null,
      },
      { headers }
    );
  } catch (error) {
    return failed(error);
  }
}
export async function POST() {
  try {
    const { accountId, userId } = await requireRole('admin');
    const rate = checkRateLimit(`portfolio:import:${accountId}`, {
      limit: 3,
      windowMs: 60000,
    });
    if (!rate.success) return rateLimitResponse(rate);
    const job = await enqueuePortfolioSync(accountId, userId);
    return Response.json(
      { runId: job.id, state: job.state },
      { status: 202, headers }
    );
  } catch (error) {
    return failed(error);
  }
}
