'use client';

import { useEffect, useState } from 'react';
import {
  portfolioRunStatus,
  portfolioSyncPending,
  syncPhases,
  type PortfolioRunStatus,
  type SyncMetrics,
} from '@/lib/collections/run-status';

const metricLabels: Record<keyof SyncMetrics, string> = {
  historyMs: 'Leitura da posição anterior',
  discoveryMs: 'Busca de contratos',
  reconciliationMs: 'Conciliação SQL',
  financialMs: 'Cálculos UAU',
  attendanceMs: 'Histórico de atendimentos UAU',
  writeMs: 'Preparação no banco',
  applyMs: 'Aplicação completa',
};
const seconds = (ms: number) =>
  ms >= 60_000
    ? `${Math.floor(ms / 60_000)} min ${Math.floor(ms / 1000) % 60} s`
    : `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(ms / 1000)} s`;

export function PortfolioImportProgress({ run }: { run: PortfolioRunStatus }) {
  const [now, setNow] = useState(() => Date.now());
  const current = portfolioRunStatus(run, now)!;
  const pending = portfolioSyncPending(current);
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, [pending, run.id]);
  if (!pending && !Object.keys(current.metrics ?? {}).length) return null;
  const phase = current.phase && syncPhases[current.phase];
  const age = current.last_progress_at
    ? Math.max(0, now - Date.parse(current.last_progress_at))
    : null;
  const heartbeatAge = current.heartbeat_at
    ? Math.max(0, now - Date.parse(current.heartbeat_at))
    : null;
  const elapsed = current.started_at
    ? Math.max(
        0,
        (current.finished_at ? Date.parse(current.finished_at) : now) -
          Date.parse(current.started_at)
      )
    : null;
  return (
    <section
      aria-label="Progresso da importação"
      className="bg-muted/40 rounded-xl p-4 text-xs"
    >
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-2"
      >
        <p className="font-medium">
          {phase ||
            (current.state === 'queued'
              ? 'Na fila da importação'
              : current.state === 'succeeded'
                ? 'Importação concluída'
                : 'Importação em andamento')}
        </p>
        {current.total_contracts != null && (
          <span className="tabular-nums">
            {current.prepared ?? 0} de {current.total_contracts} contratos
            preparados
          </span>
        )}
      </div>
      {pending &&
        current.total_contracts != null &&
        current.total_contracts > 0 && (
          <progress
            className="mt-3 h-1.5 w-full accent-emerald-500"
            aria-label="Contratos preparados"
            value={current.prepared ?? 0}
            max={current.total_contracts}
          />
        )}
      <div className="text-muted-foreground mt-2 flex flex-wrap gap-x-5 gap-y-1">
        {elapsed != null && Number.isFinite(elapsed) && (
          <span>Desde a solicitação: {seconds(elapsed)}</span>
        )}
        {(current.attempts ?? 0) > 0 && (
          <span>
            Tentativa {current.attempts}
            {current.origin === 'manual' ? ' de 3' : ''}
            {current.phase === 'retrying'
              ? ' · reinício completo previsto'
              : ''}
          </span>
        )}
        {age != null && Number.isFinite(age) && (
          <span>Último avanço há {seconds(age)}</span>
        )}
        {heartbeatAge != null && Number.isFinite(heartbeatAge) && pending && (
          <span>
            {heartbeatAge > 60_000
              ? 'Sem sinal recente do processador'
              : 'Processador ativo'}
          </span>
        )}
      </div>
      {pending && (
        <p className="text-muted-foreground mt-2">
          {current.state === 'queued'
            ? 'Aguardando o processador na VPS. '
            : ''}
          Você pode fechar esta tela. A carteira só será substituída após a
          conclusão do lote completo.
        </p>
      )}
      {current.state === 'queued' && (
        <p className="mt-2 text-amber-700 dark:text-amber-300" role="status">
          Nenhum contrato foi consultado nesta solicitação ainda. O total e o
          progresso aparecem quando o serviço de importação assumir a execução.
          {elapsed != null &&
            elapsed >= 60_000 &&
            ' A solicitação ainda não foi assumida; verifique se o serviço de importação está ativo e atualizado.'}
        </p>
      )}
      {Object.keys(current.metrics ?? {}).length > 0 && (
        <details className="text-muted-foreground mt-3">
          <summary className="cursor-pointer">Tempo por etapa</summary>
          <dl className="mt-2 grid max-w-lg grid-cols-2 gap-x-6 gap-y-1">
            {Object.entries(current.metrics ?? {}).map(
              ([key, value]) =>
                metricLabels[key as keyof SyncMetrics] &&
                typeof value === 'number' && (
                  <div key={key} className="contents">
                    <dt>{metricLabels[key as keyof SyncMetrics]}</dt>
                    <dd className="text-right tabular-nums">
                      {seconds(value)}
                    </dd>
                  </div>
                )
            )}
          </dl>
          <p className="mt-2">
            Os tempos representam as etapas da tentativa atual; consultas
            paralelas são medidas pelo tempo do grupo.
          </p>
        </details>
      )}
    </section>
  );
}
