import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { getUauConnectionRevision } from '@/lib/uau/connection-store';
import { supabaseAdmin } from '@/lib/ai/admin-client';
import { loadPortfolioSetup, readPortfolioCards } from '@/lib/collections/sync';
import type { SavedCustomerAttendances } from '@/lib/collections/attendance-categories';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };

/** Reads persisted snapshots only. No ERP history lookup on navigation. */
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin');
    const revision = await getUauConnectionRevision(accountId);
    if (
      !revision ||
      new URL(request.url).searchParams.get('revision') !== revision
    )
      return Response.json(
        { error: 'A conexão UAU mudou. Atualize a carteira.' },
        { status: 409, headers }
      );
    const settings = await loadPortfolioSetup(supabase, accountId);
    const contracts = await readPortfolioCards(
      supabase,
      accountId,
      revision,
      settings.setup
    );
    const ids = [
      ...new Set(
        contracts
          .map((c) => c.customerId)
          .filter(
            (id): id is number => Number.isSafeInteger(id) && Number(id) > 0
          )
      ),
    ];
    const customers: Record<
      number,
      {
        categories: SavedCustomerAttendances;
        updatedAt: string | null;
        failed: boolean;
      }
    > = {};
    for (let offset = 0; offset < ids.length; offset += 500) {
      const { data, error } = await supabaseAdmin()
        .from('uau_customer_attendance_cache')
        .select('person_id,categories,updated_at,failed')
        .eq('account_id', accountId)
        .eq('source_revision', revision)
        .in('person_id', ids.slice(offset, offset + 500));
      if (error)
        return Response.json(
          {
            error:
              'Não foi possível ler os atendimentos salvos. Confira a migration 126.',
          },
          { status: 503, headers }
        );
      for (const row of data ?? [])
        customers[row.person_id] = {
          categories: row.categories as SavedCustomerAttendances,
          updatedAt: row.updated_at,
          failed: row.failed,
        };
    }
    return Response.json({ customers }, { headers });
  } catch (error) {
    return toErrorResponse(error);
  }
}
