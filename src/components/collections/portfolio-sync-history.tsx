'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  History,
  Clock3,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  syncHistoryStatus,
  formatSyncHistoryDate,
  type SyncHistoryResponse,
} from '@/lib/collections/sync-history';
import { syncPhases } from '@/lib/collections/run-status';

export function PortfolioSyncHistory({ timezone }: { timezone: string }) {
  const [data, setData] = useState<SyncHistoryResponse>();
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/integrations/uau/portfolio/history?page=${page}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok)
          throw new Error(
            result.error || 'Não foi possível carregar o histórico.'
          );
        if (!controller.signal.aborted) {
          setData(result);
          setError('');
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setError(
            error instanceof Error
              ? error.message
              : 'Não foi possível carregar o histórico.'
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [page, revision]);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible')
        setRevision((value) => value + 1);
    };
    const timer = setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  const format = (value: string | null) =>
    formatSyncHistoryDate(value, timezone);
  const movePage = (value: number) => {
    setPage(value);
    setData(undefined);
    setLoading(true);
  };
  return (
    <section
      className="border-border bg-card min-w-0 overflow-hidden rounded-xl border"
      aria-label="Histórico de sincronizações"
    >
      <header className="flex flex-wrap items-start justify-between gap-3 p-5">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <History className="text-primary size-4" />
            Histórico de execuções
          </h2>
          <p className="text-muted-foreground mt-1 text-xs">
            Execuções automáticas e importações registradas. Horários em{' '}
            {timezone}. Atualização automática a cada 15 segundos.
          </p>
          {data?.nextAt && (
            <p className="mt-2 text-xs">
              Próxima execução salva: <strong>{format(data.nextAt)}</strong>
            </p>
          )}
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={loading}
          onClick={() => {
            setLoading(true);
            setRevision((value) => value + 1);
          }}
        >
          <RefreshCw className={cn('size-4', loading && 'animate-spin')} />
          Atualizar
        </Button>
      </header>
      {error && (
        <p role="alert" className="text-destructive px-5 pb-4 text-sm">
          {error}
        </p>
      )}
      {data?.scheduleError && (
        <p className="mx-5 mb-4 flex items-start gap-2 rounded-lg bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
          <AlertCircle className="size-4 shrink-0" />
          Último erro do agendamento: {data.scheduleError}
        </p>
      )}
      <div className="overflow-x-auto" aria-busy={loading}>
        <table className="w-full text-left text-xs">
          <thead className="bg-muted/40 text-muted-foreground">
            <tr>
              {[
                'Origem / agendada para',
                'Início',
                'Conclusão',
                'Resultado',
                'Contratos',
                'Detalhes',
              ].map((label) => (
                <th
                  key={label}
                  className="px-5 py-3 font-medium whitespace-nowrap"
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-border divide-y">
            {data?.executions.map((row) => {
              const status = syncHistoryStatus(row.state);
              return (
                <tr key={row.id}>
                  <td className="px-5 py-3">
                    <p className="font-medium">
                      {row.origin === 'scheduled'
                        ? 'Agendamento'
                        : 'Importação'}
                    </p>
                    <p className="text-muted-foreground mt-1 whitespace-nowrap">
                      {row.origin === 'scheduled'
                        ? format(row.scheduled_for)
                        : row.origin === 'manual'
                          ? 'Solicitada na carteira'
                          : 'Origem não registrada'}
                    </p>
                  </td>
                  <td className="px-5 py-3 whitespace-nowrap">
                    {format(row.started_at)}
                  </td>
                  <td className="px-5 py-3 whitespace-nowrap">
                    {format(row.finished_at)}
                  </td>
                  <td className="px-5 py-3">
                    <span
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full px-2 py-1 font-medium whitespace-nowrap',
                        status.color
                      )}
                    >
                      {row.state === 'queued' ? (
                        <Clock3 className="size-3" />
                      ) : row.state === 'running' ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : row.state === 'succeeded' ? (
                        <CheckCircle2 className="size-3" />
                      ) : (
                        <AlertCircle className="size-3" />
                      )}
                      {status.label}
                    </span>
                  </td>
                  <td className="px-5 py-3 tabular-nums">
                    {row.total_contracts == null
                      ? '—'
                      : row.state === 'running'
                        ? `${(row.prepared_contracts ?? 0).toLocaleString('pt-BR')} de ${row.total_contracts.toLocaleString('pt-BR')} preparados`
                        : row.total_contracts.toLocaleString('pt-BR')}
                  </td>
                  <td className="min-w-56 px-5 py-3">
                    {row.phase && (
                      <p className="mb-1">{syncPhases[row.phase]}</p>
                    )}
                    {!!row.attempt_log?.length && (
                      <details className="mb-2">
                        <summary className="cursor-pointer">
                          Ver tentativas ({row.attempt_log.length})
                        </summary>
                        <ol className="mt-2 space-y-3">
                          {row.attempt_log.map((attempt) => (
                            <li key={attempt.attempt} className="max-w-md">
                              <p className="font-medium">
                                Tentativa {attempt.attempt} ·{' '}
                                {syncHistoryStatus(attempt.state).label}
                              </p>
                              <p className="text-muted-foreground">
                                {format(attempt.startedAt)} →{' '}
                                {format(attempt.finishedAt)}
                              </p>
                              <p>
                                {attempt.prepared} contratos preparados
                                {attempt.phase
                                  ? ` · ${syncPhases[attempt.phase]}`
                                  : ''}
                              </p>
                              {attempt.error && (
                                <p className="mt-1 break-words text-amber-700 dark:text-amber-300">
                                  {attempt.error}
                                </p>
                              )}
                            </li>
                          ))}
                        </ol>
                      </details>
                    )}
                    {row.error ? (
                      <details>
                        <summary className="text-destructive cursor-pointer">
                          Ver motivo
                        </summary>
                        <p className="mt-2 max-w-md break-words">{row.error}</p>
                      </details>
                    ) : row.state === 'succeeded' ? (
                      'Carteira atualizada.'
                    ) : row.state === 'queued' ? (
                      'Aguardando o processador na VPS.'
                    ) : row.state === 'running' ? (
                      'Aguardando conclusão.'
                    ) : row.state === 'skipped' ? (
                      'Agendamento desativado antes da execução.'
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              );
            })}
            {!data?.executions.length && (
              <tr>
                <td
                  colSpan={6}
                  className="text-muted-foreground px-5 py-8 text-center"
                >
                  {loading
                    ? 'Carregando execuções…'
                    : error
                      ? 'Histórico indisponível.'
                      : 'Nenhuma execução registrada ainda.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <footer className="border-border flex items-center justify-between gap-3 border-t px-5 py-3">
        <p className="text-muted-foreground text-xs">Página {page + 1}</p>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={loading || page === 0}
            onClick={() => movePage(page - 1)}
          >
            Anterior
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={loading || !data?.hasMore}
            onClick={() => movePage(page + 1)}
          >
            Próxima
          </Button>
        </div>
      </footer>
    </section>
  );
}
