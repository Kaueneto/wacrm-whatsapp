'use client';

import { useCallback, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, Trees } from 'lucide-react';
import { PortfolioTreeMap } from './portfolio-tree-map';
import { PortfolioTreeContracts } from './portfolio-tree-contracts';
import { portfolioAnalytics } from '@/lib/collections/analytics';
import { portfolioTreeTone } from '@/lib/collections/tree';
import type { PortfolioCard } from '@/lib/collections/portfolio-types';

const money = (cents: number) =>
  new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(cents / 100);
const percent = (share: number) =>
  new Intl.NumberFormat('pt-BR', {
    style: 'percent',
    maximumFractionDigits: 1,
  }).format(share);
const PAGE_SIZE = 8;

export function PortfolioTree({
  rows,
  demo,
}: {
  rows: PortfolioCard[];
  demo: boolean;
}) {
  const analysis = useMemo(() => portfolioAnalytics(rows), [rows]);
  const [page, setPage] = useState(0);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [contractsKey, setContractsKey] = useState<string | null>(null);
  const [contractsClosing, setContractsClosing] = useState(false);
  const closeContracts = useCallback(() => setContractsClosing(true), []);
  const openContracts = useCallback((key: string) => {
    setContractsClosing(false);
    setContractsKey(key);
  }, []);
  const selectProject = useCallback((key: string | null) => {
    setSelectedKey(key);
    setContractsClosing(true);
  }, []);
  const [motionEnabled, setMotionEnabled] = useState(true);
  const pages = Math.max(1, Math.ceil(analysis.projects.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);
  const projects = useMemo(
    () =>
      analysis.projects.slice(
        currentPage * PAGE_SIZE,
        (currentPage + 1) * PAGE_SIZE
      ),
    [analysis.projects, currentPage]
  );
  const selected = projects.find((project) => project.key === selectedKey);
  const contractsProject = analysis.projects.find(
    (project) => project.key === contractsKey
  );
  const focusedIndex = projects.findIndex(
    (project) => project.key === selectedKey
  );
  const maxAmount = Math.max(
    1,
    ...analysis.projects.map((project) => project.overdueCents)
  );
  const principalLabel = analysis.usesCalculated
    ? 'Principal vencido corrigido'
    : 'Principal base vencido';

  if (!analysis.contracts)
    return (
      <section className="border-border bg-card rounded-2xl border px-6 py-20 text-center">
        <Trees className="text-muted-foreground mx-auto mb-4 size-9" />
        <h2 className="text-lg font-semibold">
          Sua árvore começa com a carteira
        </h2>
        <p className="text-muted-foreground mt-2 text-sm">
          Importe contratos para explorar as obras.
        </p>
      </section>
    );

  return (
    <section className="portfolio-tree-layout space-y-5">
      {demo && (
        <span className="inline-block rounded-full bg-amber-500/10 px-3 py-1 text-xs text-amber-700 dark:text-amber-300">
          Dados de demonstração
        </span>
      )}

      {/* Summary cards */}
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          [
            principalLabel,
            money(analysis.overdueCents),
            `${analysis.overdueContracts} contratos em atraso`,
          ],
          [
            'Obras na base importada',
            String(analysis.projects.length),
            `${analysis.contracts} contratos da base importada`,
          ],
          [
            'Principal em contratos com 55+ dias de atraso',
            money(analysis.lateCents),
            `${percent(analysis.overdueCents > 0 ? analysis.lateCents / analysis.overdueCents : 0)} do principal vencido`,
          ],
        ].map(([label, value, detail]) => (
          <div key={label} className="bg-muted/60 rounded-xl p-3.5">
            <p className="text-muted-foreground text-xs">{label}</p>
            <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums">
              {value}
            </p>
            <p className="text-muted-foreground mt-1 text-xs">{detail}</p>
          </div>
        ))}
      </div>

      {/* Main tree panel */}
      <div
        data-motion={motionEnabled ? 'running' : 'paused'}
        className="portfolio-tree text-slate-100"
      >
        <div
          className={`grid min-w-0 gap-4 ${contractsProject ? 'lg:grid-cols-[minmax(0,1fr)_380px]' : ''}`}
        >
          {/* Canvas area */}
          <div className="relative min-w-0">
            <div className="pointer-events-none absolute top-5 left-5 z-10 text-[10px] tracking-[0.18em] text-slate-400 uppercase">
              {analysis.projects.length > PAGE_SIZE
                ? `Obras ${currentPage * PAGE_SIZE + 1}–${Math.min(
                    (currentPage + 1) * PAGE_SIZE,
                    analysis.projects.length
                  )}`
                : 'Mapa da carteira'}{' '}
              · selecione um galho
            </div>

            <PortfolioTreeMap
              projects={projects}
              maxAmount={maxAmount}
              selectedKey={focusedIndex >= 0 ? selectedKey : null}
              onSelect={selectProject}
              onViewContracts={openContracts}
              usesCalculated={analysis.usesCalculated}
            />

            {/* Controls bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-5 text-xs text-slate-400">
              <button
                type="button"
                aria-pressed={!motionEnabled}
                onClick={() => setMotionEnabled(!motionEnabled)}
                className="flex items-center gap-2 rounded-lg border border-slate-700 px-2.5 py-2 text-slate-300 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-emerald-400"
              >
                {motionEnabled ? (
                  <Pause className="size-3.5" />
                ) : (
                  <Play className="size-3.5" />
                )}
                {motionEnabled ? 'Pausar animação' : 'Ativar animação'}
              </button>
              {focusedIndex >= 0 && (
                <button
                  type="button"
                  className="rounded-lg px-2.5 py-2 text-slate-300 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-emerald-400"
                  onClick={() => selectProject(null)}
                >
                  Voltar à visão geral
                </button>
              )}
              <span>
                Galhos: obras · Espessura: principal vencido · Cor: volume
                vencido
              </span>
              {pages > 1 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Obras anteriores"
                    disabled={currentPage === 0}
                    className="rounded-md border border-slate-700 p-1.5 hover:bg-slate-800 disabled:opacity-30"
                    onClick={() => setPage(currentPage - 1)}
                  >
                    <ChevronLeft className="size-4" />
                  </button>
                  <span>
                    {currentPage + 1} / {pages}
                  </span>
                  <button
                    type="button"
                    aria-label="Próximas obras"
                    disabled={currentPage === pages - 1}
                    className="rounded-md border border-slate-700 p-1.5 hover:bg-slate-800 disabled:opacity-30"
                    onClick={() => setPage(currentPage + 1)}
                  >
                    <ChevronRight className="size-4" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {contractsProject && (
            <PortfolioTreeContracts
              key={contractsProject.key}
              rows={rows}
              project={contractsProject}
              usesCalculated={analysis.usesCalculated}
              closing={contractsClosing}
              onClose={closeContracts}
              onExited={() => setContractsKey(null)}
            />
          )}
        </div>

        {/* Colour legend */}
        <div className="text-muted-foreground flex flex-wrap gap-x-5 gap-y-2 px-5 py-4 text-[11px]">
          {[
            ['#70ba91', 'Menor valor em atraso'],
            ['#b6cc68', 'Valor em atraso baixo'],
            ['#f4cf70', 'Valor em atraso intermediário'],
            ['#ff8933', 'Valor em atraso alto'],
            ['#f02238', 'Maior valor em atraso'],
            ['#94a3b8', 'Dados pendentes de conferência'],
          ].map(([color, label]) => (
            <span key={label} className="flex items-center gap-2">
              <span
                className="size-2 rounded-full"
                style={{ background: color }}
              />
              {label}
            </span>
          ))}
        </div>
      </div>

      {/* Project card grid for keyboard / touch selection */}
      <div
        className="grid gap-2 sm:grid-cols-3 xl:grid-cols-5"
        aria-label="Selecionar obra na árvore"
      >
        {projects.map((project) => (
          <button
            type="button"
            key={project.key}
            aria-pressed={selected?.key === project.key}
            onClick={() => selectProject(project.key)}
            className={`bg-muted/60 hover:bg-muted flex min-w-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-[11px] transition-colors ${
              selected?.key === project.key ? 'bg-muted text-foreground' : ''
            }`}
          >
            <span
              className="size-2 shrink-0 rounded-full"
              style={{
                background: portfolioTreeTone(project, maxAmount).color,
              }}
            />
            <span className="min-w-0">
              <span className="block truncate font-medium">
                {project.project}
              </span>
              <span className="text-muted-foreground mt-1 block">
                {project.key} · {money(project.overdueCents)}
              </span>
            </span>
          </button>
        ))}
      </div>

      <div className="text-muted-foreground grid gap-3 text-xs leading-relaxed sm:grid-cols-2">
        <p>
          <strong className="text-foreground font-medium">
            Contratos acompanhados.
          </strong>{' '}
          A sincronização busca inadimplentes e continua acompanhando os
          contratos já importados. “53 de 66” significa 53 com atraso confirmado
          entre 66 acompanhados da obra. Os demais podem estar sem atraso atual,
          com pagamento conciliado, em conferência ou cancelados. Essa diferença
          sozinha não comprova que houve pagamento. Veja a situação na lista de
          contratos.
        </p>
        <p>
          <strong className="text-foreground font-medium">
            Grupo com 55 dias ou mais.
          </strong>{' '}
          Reúne contratos cuja parcela vencida mais antiga tem pelo menos 55
          dias de atraso. O valor soma todo o vencido desses contratos,
          inclusive parcelas mais recentes. A porcentagem mostra quanto esse
          grupo representa no vencido da própria obra: 29% são R$ 29 de cada R$
          100.
        </p>
        <p>
          <strong className="text-foreground font-medium">
            Como ler as cores.
          </strong>{' '}
          Do verde ao vermelho, a cor mostra quais obras têm menor ou maior
          valor em atraso, em reais. A comparação usa a obra com o maior saldo
          vencido da base importada. Galhos mais encorpados também representam
          mais dinheiro em atraso. Verde indica um valor menor nesse grupo.
        </p>
        <p>
          <strong className="text-foreground font-medium">
            Participação no vencido.
          </strong>{' '}
          É a parcela do valor total em atraso da base importada que pertence à
          obra. Por exemplo, 10% significa R$ 10 de cada R$ 100 vencidos nessa
          base. Não é a porcentagem de contratos inadimplentes da empresa.
        </p>
        <p>
          <strong className="text-foreground font-medium">
            O que esta consulta permite analisar.
          </strong>{' '}
          A consulta é voltada aos contratos inadimplentes. Como os contratos
          adimplentes da carteira completa não estão disponíveis, não é possível
          calcular nem estimar sua taxa geral de inadimplência. As contagens e
          os valores desta tela se referem somente à base importada.
        </p>
        <p>
          <strong className="text-foreground font-medium">
            Dados em conferência.
          </strong>{' '}
          São contratos cujas informações precisam de validação antes de
          confirmar sua situação financeira. O motivo aparece nos detalhes do
          contrato. “Cancelados” inclui cancelamento ou distrato identificado,
          inclusive pendente. Os dois grupos ficam fora do vencido confirmado.
        </p>
        <p>
          {analysis.usesCalculated
            ? 'Os valores mostram o principal vencido com reajuste, sem juros e multa.'
            : 'Os valores mostram o principal base vencido, sem reajustes e encargos.'}{' '}
          {analysis.references.length > 1 &&
            'A carteira reúne posições financeiras de datas diferentes.'}{' '}
          Clique em um galho para consultar os indicadores e os contratos da
          obra.
        </p>
      </div>
    </section>
  );
}
