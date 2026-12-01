'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  GitBranch,
  Headset,
  Megaphone,
  MessageSquare,
  NotebookPen,
  UserRoundCheck,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  timelineSources,
  timelineTitle,
  mergeCustomerTimeline,
  type CustomerTimelineItem,
} from '@/lib/collections/customer-timeline';
import type { PortfolioSetup } from '@/lib/collections/setup';
import { attendanceState } from '@/lib/collections/attendance-categories';
import type { UauAttendance } from '@/lib/uau/finance-types';
import type { CustomerHistoryPage as HistoryPage } from '@/lib/collections/client-details-cache';

const visuals = {
  collection: {
    Icon: GitBranch,
    color: 'border-sky-500',
    badge: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
  },
  uau: {
    Icon: Headset,
    color: 'border-violet-500',
    badge: 'bg-violet-500/10 text-violet-700 dark:text-violet-300',
  },
  service: {
    Icon: UserRoundCheck,
    color: 'border-amber-500',
    badge: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
  broadcast: {
    Icon: Megaphone,
    color: 'border-emerald-500',
    badge: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  },
  message: {
    Icon: MessageSquare,
    color: 'border-indigo-500',
    badge: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300',
  },
  note: {
    Icon: NotebookPen,
    color: 'border-slate-500',
    badge: 'bg-muted text-muted-foreground',
  },
};
const date = (value: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(value));
const money = (cents: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
    cents / 100
  );
const states: Record<string, string> = {
  overdue: 'Em atraso',
  current: 'Sem atraso atual',
  paid: 'Regularizado por pagamento',
  cancelled: 'Cancelamento / distrato',
  review: 'Conferência necessária',
  excluded: 'Excluído da carteira',
};
const text = (value: unknown) => (typeof value === 'string' ? value : '');

function EventDetails({
  item,
  setup,
}: {
  item: CustomerTimelineItem;
  setup: PortfolioSetup;
}) {
  const detail = item.detail;
  if (item.source === 'uau') {
    const attendance = detail as unknown as UauAttendance;
    const status = attendanceState(attendance);
    return (
      <div className="mt-2 space-y-1 text-xs">
        <p>
          Atendimento #{String(detail.id)} ·{' '}
          {text(detail.category) ||
            text(detail.categoryCode) ||
            'Sem categoria informada'}{' '}
          ·{' '}
          {status === 'open'
            ? 'Em aberto'
            : status === 'closed'
              ? 'Encerrado'
              : 'Situação não reconhecida'}
        </p>
        <p className="text-muted-foreground">
          Vínculo com o cliente, abrangendo seus contratos.
        </p>
        {!!detail.responsible && (
          <p>
            Responsável atual no UAU:{' '}
            {text(detail.responsibleName) || text(detail.responsible)}
          </p>
        )}
        {!!detail.createdBy && (
          <p>
            Cadastrado por:{' '}
            {text(detail.createdByName) || text(detail.createdBy)}
          </p>
        )}
        {!!detail.description && (
          <details className="bg-muted/40 rounded-lg p-2">
            <summary className="cursor-pointer">
              Ver descrição do atendimento
            </summary>
            <p className="mt-2 break-words whitespace-pre-wrap">
              {text(detail.description)}
            </p>
          </details>
        )}
      </div>
    );
  }
  if (item.source === 'collection') {
    const stage = (id: unknown) =>
      [
        ...setup.stages,
        ...setup.projectRules.flatMap((rule) => rule.stages),
      ].find((entry) => entry.id === id)?.name ??
      (id ? String(id) : 'Sem faixa');
    return (
      <div className="text-muted-foreground mt-2 space-y-1 text-xs">
        <p>
          Venda {String(detail.sale)} · {text(detail.company)}|
          {text(detail.work)}
        </p>
        {item.kind === 'stage_changed' && (
          <p>
            {text(detail.fromLabel) || stage(detail.from)} →{' '}
            {text(detail.toLabel) || stage(detail.to)}
          </p>
        )}
        {item.kind === 'state_changed' && (
          <p>
            {states[String(detail.from)] ?? String(detail.from)} →{' '}
            {states[String(detail.to)] ?? String(detail.to)}
          </p>
        )}
        {typeof detail.toOverdue === 'number' && (
          <p>
            Principal em atraso:{' '}
            {typeof detail.fromOverdue === 'number'
              ? money(detail.fromOverdue) + ' → '
              : ''}
            {money(detail.toOverdue)}
          </p>
        )}
        {typeof detail.principalDeltaCents === 'number' && (
          <p>
            Variação do principal confirmado:{' '}
            {money(detail.principalDeltaCents)}
          </p>
        )}
      </div>
    );
  }
  if (item.source === 'service')
    return (
      <div className="text-muted-foreground mt-2 space-y-1 text-xs">
        <p>{text(detail.actor_name) || 'Sistema / autor não informado'}</p>
        {!!(detail.agent_name || detail.old_agent_name) && (
          <p>
            Responsável:{' '}
            {text(detail.old_agent_name)
              ? text(detail.old_agent_name) + ' → '
              : ''}
            {text(detail.agent_name) || 'Sem responsável'}
          </p>
        )}
        {!!(detail.team_name || detail.old_team_name) && (
          <p>
            Equipe:{' '}
            {text(detail.old_team_name)
              ? text(detail.old_team_name) + ' → '
              : ''}
            {text(detail.team_name) || 'Sem equipe'}
          </p>
        )}
      </div>
    );
  if (item.source === 'broadcast')
    return (
      <div className="text-muted-foreground mt-2 space-y-1 text-xs">
        <p className="text-foreground">{text(detail.name)}</p>
        <p>Modelo: {text(detail.template)} · Finalidade não classificada</p>
        <Link
          className="text-primary underline"
          href={'/broadcasts/' + text(detail.broadcastId)}
        >
          Ver envio em massa
        </Link>
      </div>
    );
  return (
    <div className="mt-2 text-xs">
      <p className="break-words whitespace-pre-wrap">
        {text(detail.text) ||
          text(detail.template) ||
          'Conteúdo: ' + (text(detail.contentType) || 'não informado')}
      </p>
      {item.source === 'message' && (
        <>
          <p className="text-muted-foreground mt-1">
            {detail.senderType === 'bot'
              ? 'Automação'
              : detail.senderType === 'customer'
                ? 'Cliente'
                : 'Atendente'}{' '}
            · {text(detail.status)}
          </p>
          <Link
            href={'/inbox?c=' + encodeURIComponent(text(detail.conversationId))}
            className="text-primary mt-1 inline-block underline"
          >
            Abrir conversa
          </Link>
        </>
      )}
    </div>
  );
}

type Cursor = { before: string; beforeId: string };
export function CustomerHistory({
  contractKey,
  setup,
  loadInitialPage,
}: {
  contractKey: string;
  setup: PortfolioSetup;
  loadInitialPage?: (refresh: boolean) => Promise<HistoryPage>;
}) {
  const [source, setSource] = useState('all');
  const [reload, setReload] = useState(0);
  const lastReload = useRef(0);
  const [page, setPage] = useState<HistoryPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  const load = useCallback(
    async (cursor: Cursor | null, signal: AbortSignal, refresh = false) => {
      setLoading(true);
      setError('');
      try {
        if (!cursor && source === 'all' && loadInitialPage) {
          const initial = await loadInitialPage(refresh);
          if (!signal.aborted) setPage(initial);
          return;
        }
        const params = new URLSearchParams({ contract: contractKey, source });
        if (cursor) {
          params.set('before', cursor.before);
          params.set('beforeId', cursor.beforeId);
        }
        const response = await fetch(
          '/api/integrations/uau/portfolio/timeline?' + params,
          { cache: 'no-store', signal }
        );
        const body = await response.json();
        if (!response.ok)
          throw new Error(body.error || 'Falha ao ler histórico.');
        if (!signal.aborted)
          setPage((previous) => ({
            ...body,
            items: cursor
              ? mergeCustomerTimeline(previous?.items ?? [], body.items)
              : body.items,
          }));
      } catch (error) {
        if (!signal.aborted)
          setError(
            error instanceof Error ? error.message : 'Histórico indisponível.'
          );
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    },
    [contractKey, source, loadInitialPage]
  );
  useEffect(() => {
    const pending = new AbortController();
    controller.current = pending;
    const refresh = reload !== lastReload.current;
    lastReload.current = reload;
    setPage(null);
    void load(null, pending.signal, refresh);
    return () => pending.abort();
  }, [load, reload]);
  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Histórico do cliente</h3>
        <Button
          size="sm"
          variant="ghost"
          disabled={loading}
          onClick={() => setReload((value) => value + 1)}
        >
          Atualizar histórico salvo
        </Button>
      </div>
      <p className="text-muted-foreground mt-1 text-xs">
        Atendimentos UAU, conversas, envios em massa e eventos da régua em ordem
        de data. A trilha financeira começa na primeira importação. As
        atividades de atendimento começam quando seu registro foi ativado.
      </p>
      <div
        className="mt-3 flex flex-wrap gap-1"
        aria-label="Origem dos eventos"
      >
        {Object.entries(timelineSources).map(([key, label]) => (
          <button
            type="button"
            key={key}
            aria-pressed={source === key}
            onClick={() => setSource(key)}
            className={cn(
              'rounded-full border px-2.5 py-1 text-[11px]',
              source === key
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border text-muted-foreground'
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {page && (
        <div className="text-muted-foreground mt-3 space-y-1 text-xs">
          {page.attendanceUpdatedAt ? (
            <p>
              Atendimentos UAU salvos em {date(page.attendanceUpdatedAt)}.
              {page.attendanceFailed
                ? ' A última atualização falhou; o histórico anterior foi preservado.'
                : ''}
            </p>
          ) : (
            <p>
              Atendimentos UAU ainda não sincronizados. Importe a carteira para
              carregá-los.
            </p>
          )}
          {page.missingPerson && (
            <p>
              Contrato sem código do cliente UAU. Reimporte a carteira para
              tentar obter o vínculo.
            </p>
          )}
          {!page.hasLinkedContact && (
            <p>
              Sem contato do WhatsApp vinculado ao cliente UAU. Conversas e
              envios só podem ser relacionados após confirmar esse vínculo no
              chat.
            </p>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-destructive mt-3 text-xs">
          {error}
        </p>
      )}
      <ol className="mt-5">
        {page?.items.map((item) => {
          const { Icon, color, badge } = visuals[item.source];
          return (
            <li
              key={item.id}
              className="border-border relative ml-3 border-l pb-6 pl-6 last:pb-2"
            >
              <span
                className={cn(
                  'bg-card absolute top-0 -left-3 flex size-6 items-center justify-center rounded-full border-2',
                  color
                )}
              >
                <Icon className="size-3" aria-hidden />
              </span>
              <span
                className={cn(
                  'inline-block rounded-md px-2 py-0.5 text-[10px] font-medium',
                  badge
                )}
              >
                {timelineSources[item.source]}
              </span>
              <p className="mt-1 text-sm font-medium">{timelineTitle(item)}</p>
              <time
                dateTime={item.created_at}
                className="text-muted-foreground mt-1 block text-[11px]"
              >
                {date(item.created_at)}
              </time>
              <EventDetails item={item} setup={setup} />
            </li>
          );
        })}
      </ol>
      {loading && (
        <p
          role="status"
          className="text-muted-foreground mt-3 flex items-center gap-2 text-xs"
        >
          <Loader2 className="size-3 animate-spin" />
          Lendo histórico salvo…
        </p>
      )}
      {page && !loading && !page.items.length && (
        <p className="text-muted-foreground text-xs">
          Nenhum evento desta origem registrado.
        </p>
      )}
      {page?.next && (
        <Button
          variant="outline"
          size="sm"
          disabled={loading}
          onClick={() => {
            if (controller.current)
              void load(page.next, controller.current.signal);
          }}
        >
          Carregar eventos anteriores
        </Button>
      )}
    </section>
  );
}
