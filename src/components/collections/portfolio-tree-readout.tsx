'use client';

import type { CSSProperties } from 'react';
import { Info } from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover';
import type { ProjectAnalysis } from '@/lib/collections/analytics';

const money = (value: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
    value / 100
  );
const percent = (value: number) =>
  new Intl.NumberFormat('pt-BR', {
    style: 'percent',
    maximumFractionDigits: 1,
  }).format(value);

/** Values are complete on mount. CSS reveals them without scheduling React updates. */
export function PortfolioTreeReadout({
  project,
  x,
  y,
  onViewContracts,
  usesCalculated,
}: {
  project: ProjectAnalysis;
  x: number;
  y: number;
  onViewContracts?: () => void;
  usesCalculated?: boolean;
}) {
  const rows = [
    [
      usesCalculated ? 'Principal vencido corrigido' : 'Principal base vencido',
      money(project.overdueCents),
      usesCalculated
        ? 'Principal das parcelas vencidas mais correção por índices informada pelo UAU, na data da posição. Não inclui juros e multa.'
        : 'Principal das parcelas vencidas, sem correção por índices, juros e multa.',
    ],
    [
      'Participação no vencido',
      percent(project.share),
      'Valor vencido desta obra dividido pelo total vencido da base importada. Não é a taxa de inadimplência da empresa.',
    ],
    [
      'Em atraso / acompanhados',
      `${project.overdueContracts} de ${project.contracts}`,
      'Contratos com atraso confirmado entre todos os contratos acompanhados desta obra. O total também pode incluir contratos sem atraso atual, com pagamento conciliado, em conferência ou cancelados. A diferença não comprova pagamento.',
    ],
    [
      'Maior atraso',
      project.maxDelay > 0
        ? `${project.maxDelay} dias`
        : 'Sem atraso operacional',
      'Dias de atraso da parcela vencida mais antiga entre os contratos com atraso confirmado, na data da posição importada.',
    ],
    [
      'Vencido em contratos com 55 dias ou mais',
      money(project.lateCents),
      'Soma de todo o principal vencido dos contratos cujo maior atraso é de pelo menos 55 dias. Inclui também parcelas mais recentes desses contratos; não soma apenas parcelas com 55 dias de atraso.',
    ],
    [
      'Parte do vencido nesse grupo',
      percent(
        project.overdueCents > 0 ? project.lateCents / project.overdueCents : 0
      ),
      'Valor vencido dos contratos com atraso máximo de 55 dias ou mais dividido pelo vencido total desta obra. Por exemplo, 29% significa R$ 29 de cada R$ 100 vencidos da obra.',
    ],
    [
      'Em conferência / cancelados',
      `${project.review} / ${project.cancelled}`,
      'Primeiro número: contratos cujas informações precisam de validação antes de confirmar sua situação financeira. Segundo: contratos com cancelamento ou distrato identificado, inclusive pendente. Ambos ficam fora do vencido confirmado. Consulte o motivo na lista de contratos.',
    ],
  ];
  return (
    <div
      data-tree-indicators={project.key}
      className="portfolio-tree-readout"
      style={
        { '--readout-x': `${x}%`, '--readout-y': `${y}%` } as CSSProperties
      }
    >
      <p className="portfolio-tree-readout-name">{project.project}</p>
      <p className="portfolio-tree-readout-code">
        Empresa {project.company} · Obra {project.work}
      </p>
      <p className="portfolio-tree-readout-code">
        Base de cobrança importada, sem a carteira completa da empresa.
      </p>
      <dl>
        {rows.map(([label, value, explanation], index) => (
          <div
            key={label}
            className="portfolio-tree-type-line"
            style={{ animationDelay: `${index * 55}ms` }}
          >
            <dt className="flex min-w-0 items-start gap-1.5">
              <Popover>
                <PopoverTrigger
                  aria-label={`Entenda: ${label}`}
                  className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-400 hover:text-slate-100 focus-visible:outline-2 focus-visible:outline-emerald-300"
                >
                  <Info className="size-3.5" aria-hidden="true" />
                </PopoverTrigger>
                <PopoverContent
                  side="top"
                  className="max-w-[calc(100vw-24px)] border border-slate-700 bg-slate-950 text-slate-100"
                  onKeyDown={(event) => event.stopPropagation()}
                >
                  <PopoverTitle className="text-xs">{label}</PopoverTitle>
                  <PopoverDescription className="text-xs leading-relaxed text-slate-300">
                    {explanation}
                  </PopoverDescription>
                </PopoverContent>
              </Popover>
              <span>{label}</span>
            </dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {onViewContracts && (
        <button
          type="button"
          className="portfolio-tree-contract-button"
          onClick={onViewContracts}
        >
          Ver contratos desta obra <span aria-hidden="true">→</span>
        </button>
      )}
    </div>
  );
}
