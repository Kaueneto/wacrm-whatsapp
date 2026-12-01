import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { getUauConnectionRevision } from '@/lib/uau/connection-store';
import { supabaseAdmin } from '@/lib/ai/admin-client';
import {
  loadPortfolioSetup,
  projectInScope,
  readPortfolioCards,
} from '@/lib/collections/sync';
import type { CollectionSnapshot } from '@/lib/collections/portfolio-types';
import {
  timelineSources,
  type CustomerTimelineItem,
} from '@/lib/collections/customer-timeline';

const headers = { 'Cache-Control': 'no-store' };
export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin');
    const params = new URL(request.url).searchParams;
    const key = params.get('contract');
    const source = params.get('source') ?? 'all';
    const before = params.get('before');
    const beforeId = params.get('beforeId');
    if (
      !key ||
      key.length > 150 ||
      !Object.hasOwn(timelineSources, source) ||
      (before !== null && !Number.isFinite(Date.parse(before))) ||
      (before === null) !== (beforeId === null) ||
      (beforeId !== null && (!beforeId || beforeId.length > 200))
    )
      return Response.json(
        { error: 'Filtro de histórico inválido.' },
        { status: 400, headers }
      );
    const revision = await getUauConnectionRevision(accountId);
    if (!revision)
      return Response.json(
        { error: 'Conexão UAU não configurada.' },
        { status: 409, headers }
      );
    const [stored, settings] = await Promise.all([
      supabase
        .from('collection_contracts')
        .select(
          'customerId:data->customerId,company:data->>company,work:data->>work'
        )
        .eq('account_id', accountId)
        .eq('source_revision', revision)
        .eq('contract_key', key)
        .maybeSingle(),
      loadPortfolioSetup(supabase, accountId),
    ]);
    if (stored.error)
      return Response.json(
        { error: 'Falha ao carregar o contrato.' },
        { status: 503, headers }
      );
    const contract = stored.data as Pick<
      CollectionSnapshot,
      'customerId' | 'company' | 'work'
    > | null;
    if (
      !contract ||
      !projectInScope(settings.setup, contract.company, contract.work)
    )
      return Response.json(
        { error: 'Contrato fora do escopo da carteira.' },
        { status: 404, headers }
      );
    const personId =
      Number.isSafeInteger(contract.customerId) &&
      Number(contract.customerId) > 0
        ? contract.customerId!
        : null;
    // Resolve sibling contracts for this customer, never the entire portfolio.
    const cards = personId
      ? await readPortfolioCards(
          supabase,
          accountId,
          revision,
          settings.setup,
          personId
        )
      : [];
    const keys = personId
      ? cards
          .filter((card) => card.customerId === personId)
          .map((card) => card.key)
      : [key];
    const admin = supabaseAdmin();
    const [timeline, cache, links] = await Promise.all([
      admin.rpc('collection_customer_timeline', {
        p_account: accountId,
        p_revision: revision,
        p_person: personId,
        p_contracts: keys,
        p_source: source,
        p_before: before,
        p_before_id: beforeId,
        p_limit: 51,
      }),
      personId
        ? admin
            .from('uau_customer_attendance_cache')
            .select('updated_at,failed')
            .eq('account_id', accountId)
            .eq('source_revision', revision)
            .eq('person_id', personId)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      personId
        ? admin
            .from('contact_uau_links')
            .select('contact_id')
            .eq('account_id', accountId)
            .eq('connection_revision', revision)
            .eq('person_id', personId)
            .limit(1)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (timeline.error || cache.error || links.error)
      return Response.json(
        {
          error:
            'Não foi possível ler o histórico do cliente. Confira a migration 126.',
        },
        { status: 503, headers }
      );
    if ((await getUauConnectionRevision(accountId)) !== revision)
      return Response.json(
        { error: 'A conexão UAU mudou. Atualize a carteira.' },
        { status: 409, headers }
      );
    const rows = (timeline.data ?? []) as CustomerTimelineItem[];
    const items = rows.slice(0, 50);
    const last = items.at(-1);
    return Response.json(
      {
        items,
        next:
          rows.length > 50 && last
            ? { before: last.created_at, beforeId: last.id }
            : null,
        attendanceUpdatedAt: cache.data?.updated_at ?? null,
        attendanceFailed: cache.data?.failed ?? false,
        missingPerson: !personId,
        hasLinkedContact: !!links.data?.length,
      },
      { headers }
    );
  } catch (error) {
    return toErrorResponse(error);
  }
}
