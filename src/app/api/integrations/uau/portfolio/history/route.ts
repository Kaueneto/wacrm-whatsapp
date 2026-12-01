import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { SYNC_HISTORY_PAGE_SIZE } from '@/lib/collections/sync-history';

const headers = { 'Cache-Control': 'no-store' };
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin');
    const rawPage = new URL(request.url).searchParams.get('page') ?? '0';
    if (!/^\d+$/.test(rawPage) || Number(rawPage) > 10000) {
      return Response.json(
        { error: 'Página inválida.' },
        { status: 400, headers }
      );
    }
    const start = Number(rawPage) * SYNC_HISTORY_PAGE_SIZE;
    const [history, settings] = await Promise.all([
      supabase
        .from('collection_sync_execution_history')
        .select(
          'id,origin,scheduled_for,started_at,finished_at,state,total_contracts,error,phase,attempts,attempt_log,prepared_contracts'
        )
        .eq('account_id', accountId)
        .order('started_at', { ascending: false })
        .order('id', { ascending: false })
        .range(start, start + SYNC_HISTORY_PAGE_SIZE),
      supabase
        .from('collection_portfolio_settings')
        .select('setup,schedule_next_at,schedule_error')
        .eq('account_id', accountId)
        .maybeSingle(),
    ]);
    if (history.error || settings.error) {
      const code = history.error?.code ?? settings.error?.code;
      return Response.json(
        {
          error: ['42P01', '42703', 'PGRST204', 'PGRST205'].includes(code ?? '')
            ? 'O histórico ainda não está disponível no banco. Aplique a migration 116.'
            : 'Não foi possível carregar o histórico das sincronizações. Tente novamente.',
        },
        { status: 503, headers }
      );
    }
    const rows = history.data ?? [];
    return Response.json(
      {
        executions: rows.slice(0, SYNC_HISTORY_PAGE_SIZE),
        hasMore: rows.length > SYNC_HISTORY_PAGE_SIZE,
        nextAt: settings.data?.setup?.schedule?.enabled
          ? settings.data.schedule_next_at
          : null,
        scheduleError: settings.data?.schedule_error ?? null,
      },
      { headers }
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
