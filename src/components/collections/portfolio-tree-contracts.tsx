'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';
import {
  financialLabels,
  portfolioFinancialState,
  type ProjectAnalysis,
} from '@/lib/collections/analytics';
import type { PortfolioCard } from '@/lib/collections/portfolio-types';

const PAGE_SIZE = 20;
const money = (value: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
    value / 100
  );

export function PortfolioTreeContracts({
  rows,
  project,
  usesCalculated,
  onClose,
  closing = false,
  onExited,
}: {
  rows: PortfolioCard[];
  project: ProjectAnalysis;
  usesCalculated: boolean;
  onClose: () => void;
  closing?: boolean;
  onExited?: () => void;
}) {
  const contracts = useMemo(
    () =>
      rows
        .filter(
          (row) =>
            row.company === project.company &&
            row.work === project.work &&
            portfolioFinancialState(row) !== 'excluded'
        )
        .sort(
          (a, b) =>
            b.delay - a.delay || a.sale - b.sale || a.id.localeCompare(b.id)
        ),
    [rows, project]
  );
  const [page, setPage] = useState(0);
  const [opened, setOpened] = useState<string | null>(null);
  const pages = Math.max(1, Math.ceil(contracts.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages - 1);
  return (
    <aside
      className="portfolio-tree-contracts"
      data-closing={closing}
      inert={closing}
      onAnimationEnd={(event) => {
        if (
          event.target === event.currentTarget &&
          event.animationName === 'portfolio-tree-contracts-out' &&
          closing
        )
          onExited?.();
      }}
      aria-label={`Contratos de ${project.project}`}
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] tracking-widest text-slate-400 uppercase">
            Contratos da obra
          </p>
          <h3 className="mt-2 text-sm font-medium break-words text-slate-100">
            {project.project}
          </h3>
          <p className="mt-1 text-xs break-words text-slate-400">
            {contracts.length}{' '}
            {contracts.length === 1 ? 'contrato' : 'contratos'} · Empresa{' '}
            {project.company} · Obra {project.work}
          </p>
          <p className="mt-2 text-[10px] text-slate-500">
            Maior atraso primeiro
          </p>
        </div>
        <button
          type="button"
          aria-label="Fechar contratos"
          onClick={onClose}
          className="rounded p-1 text-slate-300 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-emerald-300"
        >
          <X className="size-4" />
        </button>
      </header>
      <div className="portfolio-tree-contract-list">
        {contracts
          .slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)
          .map((row) => {
            const state = portfolioFinancialState(row);
            const due =
              state === 'overdue'
                ? usesCalculated
                  ? row.snapshot!.calculated!.overduePrincipalCents
                  : row.principalCents
                : 0;
            const isOpen = opened === row.id;
            return (
              <article key={row.id} className="rounded-lg bg-white/[.055]">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpened(isOpen ? null : row.id)}
                  className="w-full rounded-lg p-3 text-left focus-visible:outline-2 focus-visible:outline-emerald-300"
                >
                  <span className="flex items-center justify-between gap-3">
                    <span className="min-w-0 flex-1 text-xs font-medium break-words text-slate-100">
                      {row.customer}
                    </span>
                    <ChevronDown
                      className={`size-3.5 shrink-0 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                    />
                  </span>
                  <span className="mt-1 block text-[11px] break-words text-slate-400">
                    Contrato {row.sale} · Unidade {row.unit}
                  </span>
                  <span className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                    <span
                      className={
                        state === 'overdue'
                          ? 'text-amber-200'
                          : 'text-slate-400'
                      }
                    >
                      {financialLabels[state]}
                    </span>
                    <span className="text-slate-200 tabular-nums">
                      {state === 'review'
                        ? 'Saldo em conferência'
                        : state === 'cancelled'
                          ? 'Fora do vencido'
                          : `${money(due)} vencido`}
                    </span>
                  </span>
                </button>
                {isOpen && (
                  <dl className="space-y-2 px-3 pb-3 text-[11px] text-slate-300">
                    {[
                      [
                        'Maior atraso',
                        state === 'overdue'
                          ? `${row.delay} dias`
                          : 'Sem atraso confirmado',
                      ],
                      ['Parcelas em atraso', String(row.installments)],
                      ['Responsável', row.agent || 'Sem responsável'],
                      [
                        'Data da posição',
                        row.snapshot?.referenceDate
                          ? new Intl.DateTimeFormat('pt-BR', {
                              timeZone: 'UTC',
                            }).format(
                              new Date(
                                row.snapshot.referenceDate + 'T00:00:00Z'
                              )
                            )
                          : 'Indisponível',
                      ],
                    ].map(([label, value]) => (
                      <div key={label} className="flex justify-between gap-3">
                        <dt className="text-slate-400">{label}</dt>
                        <dd className="text-right">{value}</dd>
                      </div>
                    ))}
                    {row.snapshot?.reason && (
                      <div>
                        <dt className="text-slate-400">
                          Observação da conciliação
                        </dt>
                        <dd className="mt-1 leading-relaxed">
                          {row.snapshot.reason}
                        </dd>
                      </div>
                    )}
                  </dl>
                )}
              </article>
            );
          })}
        {!contracts.length && (
          <p className="text-xs text-slate-400">
            Nenhum contrato disponível para esta obra.
          </p>
        )}
      </div>
      {pages > 1 && (
        <nav
          aria-label="Páginas de contratos"
          className="flex items-center justify-between text-xs text-slate-300"
        >
          <button
            type="button"
            aria-label="Contratos anteriores"
            disabled={!currentPage}
            onClick={() => setPage(currentPage - 1)}
            className="rounded p-2 hover:bg-white/10 disabled:opacity-30"
          >
            <ChevronLeft className="size-4" />
          </button>
          <span>
            {currentPage + 1} / {pages}
          </span>
          <button
            type="button"
            aria-label="Próximos contratos"
            disabled={currentPage + 1 >= pages}
            onClick={() => setPage(currentPage + 1)}
            className="rounded p-2 hover:bg-white/10 disabled:opacity-30"
          >
            <ChevronRight className="size-4" />
          </button>
        </nav>
      )}
    </aside>
  );
}
