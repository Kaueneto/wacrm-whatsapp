'use client';

import { useId, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChartNoAxesCombined,
  CircleAlert,
  Layers3,
  Info,
} from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Bar,
  BarChart,
  CartesianGrid,
  XAxis,
  YAxis,
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import { Button } from '@/components/ui/button';
import { portfolioAnalytics } from '@/lib/collections/analytics';
import type {
  FinancialState,
  PortfolioCard,
} from '@/lib/collections/portfolio-types';

const money = (cents: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
    cents / 100
  );
const percent = (value: number) =>
  new Intl.NumberFormat('pt-BR', {
    style: 'percent',
    maximumFractionDigits: 1,
  }).format(value);
const stateColors: Record<FinancialState, string> = {
  overdue: '#f97316',
  current: '#38bdf8',
  paid: '#10b981',
  review: '#f59e0b',
  cancelled: '#a78bfa',
  excluded: '#94a3b8',
};
const panel = 'bg-muted/30 min-w-0 rounded-2xl p-5';

function NeonBarChart({
  entries,
  total,
  tone = 'orange',
  horizontal = false,
  category,
  moneyMetric,
}: {
  entries: {
    label: string;
    value: number;
    formatted: string;
    detail: string;
  }[];
  total: number;
  tone?: 'orange' | 'blue';
  horizontal?: boolean;
  category: string;
  moneyMetric: boolean;
}) {
  const id = useId().replace(/:/g, '');
  const colors =
    tone === 'orange'
      ? ['#fbbf24', '#fb923c', '#f97316', '#fb7185', '#e879f9', '#a78bfa']
      : ['#22d3ee', '#60a5fa', '#a78bfa', '#e879f9', '#2dd4bf', '#fbbf24'];
  const tickFormat = (value: number) =>
    new Intl.NumberFormat('pt-BR', {
      notation: 'compact',
      maximumFractionDigits: 1,
      ...(moneyMetric ? { style: 'currency', currency: 'BRL' } : {}),
    }).format(moneyMetric ? value / 100 : value);
  return (
    <div className="mt-5">
      <div
        className="w-full text-xs"
        style={{
          height: horizontal ? Math.max(280, entries.length * 40) : 300,
        }}
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            accessibilityLayer
            data={entries}
            layout={horizontal ? 'vertical' : 'horizontal'}
            margin={{ top: 14, right: 16, bottom: 8, left: 0 }}
            barCategoryGap="28%"
          >
            <defs>
              {colors.map((color, index) => (
                <linearGradient
                  key={color}
                  id={id + '-fill-' + index}
                  x1="0"
                  y1={horizontal ? '0' : '1'}
                  x2={horizontal ? '1' : '0'}
                  y2="0"
                >
                  <stop offset="0%" stopColor={color} stopOpacity={0.25} />
                  <stop offset="100%" stopColor={color} stopOpacity={0.95} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid
              vertical={horizontal}
              horizontal={!horizontal}
              stroke="var(--border)"
              strokeDasharray="3 6"
              strokeOpacity={0.6}
            />
            <XAxis
              type={horizontal ? 'number' : 'category'}
              dataKey={horizontal ? undefined : 'label'}
              tickFormatter={horizontal ? tickFormat : undefined}
              tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              tickMargin={12}
              interval={horizontal ? undefined : 0}
              allowDecimals={moneyMetric}
              minTickGap={12}
            />
            <YAxis
              type={horizontal ? 'category' : 'number'}
              dataKey={horizontal ? 'label' : undefined}
              tickFormatter={horizontal ? undefined : tickFormat}
              tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              tickMargin={10}
              width={horizontal ? 100 : moneyMetric ? 85 : 40}
              allowDecimals={moneyMetric}
            />
            <Tooltip
              cursor={{ fill: 'var(--foreground)', fillOpacity: 0.04 }}
              formatter={(value) => [
                (moneyMetric ? money(Number(value)) : String(value)) +
                  ' · ' +
                  percent(total > 0 ? Number(value) / total : 0),
                category,
              ]}
              contentStyle={{
                background: 'var(--popover)',
                border: '1px solid var(--border)',
                borderRadius: 12,
                color: 'var(--popover-foreground)',
                boxShadow: '0 12px 32px rgb(0 0 0 / 0.15)',
              }}
              itemStyle={{ color: 'var(--popover-foreground)' }}
              labelStyle={{ color: 'var(--muted-foreground)', marginBottom: 6 }}
            />
            <Bar
              dataKey="value"
              name={category}
              maxBarSize={42}
              radius={horizontal ? [0, 6, 6, 0] : [6, 6, 0, 0]}
              isAnimationActive={false}
            >
              {entries.map((entry, index) => (
                <Cell
                  key={entry.label}
                  fill={'url(#' + id + '-fill-' + (index % colors.length) + ')'}
                  stroke={colors[index % colors.length]}
                  strokeWidth={1}
                  style={{
                    filter:
                      'drop-shadow(0 0 4px ' +
                      colors[index % colors.length] +
                      '55)',
                  }}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <ul className="border-border/60 mt-4 flex flex-wrap gap-x-4 gap-y-2 border-t pt-4">
        {entries.map((entry, index) => (
          <li
            key={entry.label}
            className="text-muted-foreground flex items-center gap-2 text-[11px]"
          >
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-full"
              style={{
                background: colors[index % colors.length],
                boxShadow: '0 0 6px ' + colors[index % colors.length] + '66',
              }}
            />
            <span>
              {entry.label}:{' '}
              <span className="text-foreground tabular-nums">
                {entry.formatted}
              </span>
              <span className="sr-only"> · {entry.detail}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PortfolioAnalytics({
  rows,
  demo,
  onViewContracts,
  onViewReview,
}: {
  rows: PortfolioCard[];
  demo: boolean;
  onViewContracts: (company: string, work: string) => void;
  onViewReview?: () => void;
}) {
  const analysis = useMemo(() => portfolioAnalytics(rows), [rows]);
  const [metric, setMetric] = useState('amount');
  const [grouping, setGrouping] = useState('project');
  const moneyMetric = metric === 'amount';
  const principalLabel = analysis.usesCalculated
    ? 'Principal vencido com reajuste'
    : 'Principal base vencido';
  const category = moneyMetric ? principalLabel : 'Contratos em atraso';
  const format = moneyMetric ? money : (value: number) => String(value);
  const distributionTotal = analysis.aging.reduce(
    (sum, bucket) =>
      sum + (moneyMetric ? bucket.amountCents : bucket.contracts),
    0
  );
  const ranked =
    grouping === 'project'
      ? analysis.projects.map((project) => ({
          label: project.key,
          [category]: moneyMetric
            ? project.overdueCents
            : project.overdueContracts,
        }))
      : analysis.companies.map((company) => ({
          label: `Empresa ${company.key}`,
          [category]: moneyMetric ? company.amountCents : company.contracts,
        }));
  ranked.sort((a, b) => Number(b[category]) - Number(a[category]));
  const top = analysis.projects[0];
  if (!analysis.contracts)
    return (
      <section className={`${panel} py-14 text-center`}>
        <ChartNoAxesCombined className="text-muted-foreground mx-auto mb-3 size-8" />
        <h2 className="font-semibold">Nenhum contrato no recorte atual</h2>
        <p className="text-muted-foreground mt-2 text-sm">
          Ajuste os filtros para analisar a carteira importada.
        </p>
      </section>
    );
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="sr-only">Análises da cobrança</h2>
        {demo && (
          <span className="text-muted-foreground text-xs">
            Dados de demonstração
          </span>
        )}
        <div className="ml-auto flex items-end gap-2">
          <label className="text-muted-foreground space-y-1 text-xs">
            <span className="block">Exibir nos gráficos</span>
            <select
              className="border-input bg-background h-9 rounded-lg border px-3 text-sm"
              value={metric}
              onChange={(e) => setMetric(e.target.value)}
            >
              <option value="amount">{principalLabel}</option>
              <option value="contracts">Quantidade de contratos</option>
            </select>
          </label>
          <Popover>
            <PopoverTrigger
              aria-label="Entenda a medida dos gráficos"
              className="text-muted-foreground hover:text-foreground flex size-9 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-emerald-300"
            >
              <Info className="size-4" aria-hidden="true" />
            </PopoverTrigger>
            <PopoverContent className="max-w-[calc(100vw-24px)]">
              <PopoverTitle>Medida dos gráficos</PopoverTitle>
              <PopoverDescription className="text-xs leading-relaxed">
                {analysis.usesCalculated
                  ? 'Principal com reajuste por índices, sem juros ou multa. O saldo total aberto inclui os encargos calculados pelo UAU.'
                  : demo
                    ? 'Valores base da demonstração, sem reajustes ou encargos.'
                    : 'Valores base, sem reajustes ou encargos. Sincronize todo o recorte na mesma data para exibir os valores atualizados.'}{' '}
                Os gráficos seguem os filtros acima.
              </PopoverDescription>
            </PopoverContent>
          </Popover>
        </div>
      </div>
      {analysis.references.length > 1 && (
        <p
          role="status"
          className="rounded-lg bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300"
        >
          O recorte contém posições de datas diferentes. Confira as últimas
          sincronizações antes de comparar os empreendimentos.
        </p>
      )}
      <div className="grid gap-3 lg:grid-cols-3">
        <div className="bg-muted/40 min-w-0 rounded-xl p-4">
          <p className="text-muted-foreground flex items-center gap-2 text-xs">
            <Layers3 className="size-4" />
            Concentração por obra
          </p>
          <p className="mt-2 text-lg font-semibold">
            {top && analysis.overdueCents > 0
              ? `${top.key} · ${percent(top.share)}`
              : 'Sem principal vencido'}
          </p>
          <p className="text-muted-foreground mt-1 text-xs">
            {top && analysis.overdueCents > 0
              ? `${top.project} concentra ${money(top.overdueCents)} do vencido operacional.`
              : 'Nenhuma obra com saldo vencido operacional no recorte.'}
          </p>
        </div>
        <div className="min-w-0 rounded-xl bg-red-500/5 p-4">
          <p className="text-muted-foreground text-xs">
            Principal em contratos com 55+ dias de atraso
          </p>
          <p className="mt-2 text-lg font-semibold break-words text-red-700 tabular-nums dark:text-red-300">
            {money(analysis.lateCents)}
          </p>
          <p className="text-muted-foreground mt-1 text-xs">
            {analysis.lateContracts} de {analysis.overdueContracts} contratos em
            atraso no recorte.
          </p>
          <p className="text-muted-foreground mt-1 text-xs">
            Esse grupo concentra{' '}
            {percent(
              analysis.overdueCents
                ? analysis.lateCents / analysis.overdueCents
                : 0
            )}{' '}
            do principal vencido: {money(analysis.lateCents)} de{' '}
            {money(analysis.overdueCents)}.
          </p>
          <p className="text-muted-foreground mt-2 text-xs">
            O atraso considera a parcela vencida mais antiga. O valor soma todo
            o principal vencido desses contratos.
          </p>
        </div>
        <div className="min-w-0 rounded-xl bg-amber-500/5 p-4">
          <p className="text-muted-foreground flex items-center gap-2 text-xs">
            <CircleAlert className="size-4" />
            Atenção antes da cobrança
          </p>
          <p className="mt-2 text-lg font-semibold">
            {analysis.review} em conferência · {analysis.cancelled} cancelado(s)
          </p>
          <p className="text-muted-foreground mt-1 text-xs">
            {money(analysis.reviewCents)} de principal em conferência. Esses
            contratos e os cancelados ficam fora do vencido operacional.
          </p>
          <p className="text-muted-foreground mt-2 text-xs">
            Em conferência: informações que precisam de validação para confirmar
            a situação financeira. O motivo aparece nos detalhes de cada
            contrato.
          </p>
          {analysis.review > 0 && onViewReview && (
            <Button
              variant="ghost"
              size="sm"
              className="mt-2"
              onClick={onViewReview}
            >
              Ver contratos em conferência <ArrowRight className="size-3.5" />
            </Button>
          )}
        </div>
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <section
          className={`${panel} bg-gradient-to-br from-orange-500/[0.04] to-transparent`}
        >
          <h3 className="text-sm font-semibold">Distribuição por atraso</h3>
          <p className="text-muted-foreground mt-1 text-xs">
            Cada contrato entra na faixa do seu maior atraso.
          </p>
          <div className="border-border/60 mt-5 border-b pb-4">
            <p className="text-muted-foreground text-[11px]">{category}</p>
            <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
              {format(distributionTotal)}
            </p>
          </div>
          <NeonBarChart
            category={category}
            moneyMetric={moneyMetric}
            total={distributionTotal}
            entries={analysis.aging.map((bucket) => ({
              label: bucket.label,
              value: moneyMetric ? bucket.amountCents : bucket.contracts,
              formatted: format(
                moneyMetric ? bucket.amountCents : bucket.contracts
              ),
              detail: moneyMetric
                ? `${bucket.contracts} contrato(s)`
                : money(bucket.amountCents),
            }))}
          />
          {distributionTotal === 0 && (
            <p className="text-muted-foreground mt-4 text-xs">
              Sem {moneyMetric ? 'principal vencido' : 'contratos em atraso'} no
              recorte atual.
            </p>
          )}
        </section>
        <section
          className={`${panel} bg-gradient-to-br from-sky-500/[0.04] to-transparent`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold">Maiores concentrações</h3>
              <p className="text-muted-foreground mt-1 text-xs">
                Até 10 grupos com maior{' '}
                {moneyMetric ? 'principal vencido' : 'quantidade em atraso'}.
              </p>
            </div>
            <select
              aria-label="Agrupar concentração por"
              className="border-input bg-background h-8 rounded-lg border px-2 text-xs"
              value={grouping}
              onChange={(e) => setGrouping(e.target.value)}
            >
              <option value="project">Empresa e obra</option>
              <option value="company">Empresa</option>
            </select>
          </div>
          <NeonBarChart
            tone="blue"
            horizontal
            category={category}
            moneyMetric={moneyMetric}
            total={ranked.reduce(
              (sum, entry) => sum + Number(entry[category]),
              0
            )}
            entries={ranked
              .filter((entry) => Number(entry[category]) > 0)
              .slice(0, 10)
              .map((entry) => ({
                label: entry.label,
                value: Number(entry[category]),
                formatted: format(Number(entry[category])),
                detail: 'Participação no total do recorte',
              }))}
          />
          {!ranked.some((entry) => Number(entry[category]) > 0) && (
            <p className="text-muted-foreground py-12 text-center text-sm">
              Nenhum grupo em atraso no recorte atual.
            </p>
          )}
        </section>
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(280px,1fr)_minmax(0,2fr)]">
        <section className={panel}>
          <h3 className="text-sm font-semibold">Situação dos contratos</h3>
          <p className="text-muted-foreground mt-1 text-xs">
            Quantidade por situação financeira conciliada.
          </p>
          <div className="relative mt-3 h-52">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart accessibilityLayer>
                <Pie
                  data={analysis.states}
                  dataKey="count"
                  nameKey="label"
                  innerRadius={66}
                  outerRadius={86}
                  cornerRadius={5}
                  paddingAngle={4}
                  isAnimationActive={false}
                >
                  {analysis.states.map((state) => (
                    <Cell
                      key={state.state}
                      fill={stateColors[state.state]}
                      stroke="var(--card)"
                    />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value) => `${value} contrato(s)`}
                  contentStyle={{
                    background: 'var(--popover)',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    color: 'var(--popover-foreground)',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <strong className="text-2xl tabular-nums">
                {analysis.contracts}
              </strong>
              <span className="text-muted-foreground text-[10px]">
                contratos
              </span>
            </div>
          </div>
          <ul className="space-y-2">
            {analysis.states.map((state) => (
              <li
                key={state.state}
                className="flex items-center justify-between gap-3 text-xs"
              >
                <span className="flex items-center gap-2">
                  <span
                    className="size-2 rounded-full"
                    style={{ background: stateColors[state.state] }}
                  />
                  {state.label}
                </span>
                <span className="text-muted-foreground tabular-nums">
                  {state.count} · {percent(state.count / analysis.contracts)}
                </span>
              </li>
            ))}
          </ul>
        </section>
        <section className={panel}>
          <h3 className="text-sm font-semibold">
            Conferência por empresa e obra
          </h3>
          <p className="text-muted-foreground mt-1 text-xs">
            Compare o principal vencido com o saldo aberto, que inclui parcelas
            futuras.
          </p>
          <div
            role="region"
            aria-label="Conferência por empresa e obra"
            tabIndex={0}
            className="border-border mt-4 max-h-[440px] overflow-auto rounded-lg border"
          >
            <table className="w-full min-w-[850px] text-left text-xs">
              <thead className="bg-card sticky top-0">
                <tr>
                  {[
                    'Empresa | Obra',
                    'Contratos',
                    'Em atraso',
                    principalLabel,
                    analysis.usesCalculated
                      ? 'Saldo atualizado com encargos'
                      : 'Saldo base aberto',
                    'Participação',
                    'Maior atraso',
                    'Alertas',
                    '',
                  ].map((label) => (
                    <th
                      key={label}
                      className="border-border border-b px-3 py-3 font-medium whitespace-nowrap"
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {analysis.projects.map((project) => (
                  <tr
                    key={project.key}
                    className="border-border hover:bg-muted/20 border-b last:border-b-0"
                  >
                    <td className="px-3 py-3">
                      <code className="font-medium">{project.key}</code>
                      <p
                        className="text-muted-foreground mt-1 max-w-48 truncate"
                        title={project.project}
                      >
                        {project.project}
                      </p>
                    </td>
                    <td className="px-3 py-3 tabular-nums">
                      {project.contracts}
                    </td>
                    <td className="px-3 py-3 tabular-nums">
                      {project.overdueContracts}
                    </td>
                    <td className="px-3 py-3 font-medium whitespace-nowrap tabular-nums">
                      {money(project.overdueCents)}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap tabular-nums">
                      {money(project.openCents)}
                    </td>
                    <td className="px-3 py-3 tabular-nums">
                      {percent(project.share)}
                    </td>
                    <td className="px-3 py-3 tabular-nums">
                      {project.maxDelay ? `${project.maxDelay} dias` : '—'}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      {project.review || project.cancelled
                        ? `${project.review} conferir · ${project.cancelled} cancelados`
                        : '—'}
                    </td>
                    <td className="px-3 py-3">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={`Ver contratos de ${project.key}`}
                        onClick={() =>
                          onViewContracts(project.company, project.work)
                        }
                      >
                        <ArrowRight className="size-4" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
      <p className="text-muted-foreground text-[11px]">
        Os indicadores representam o recorte importado e filtrado, não toda a
        base do UAU. Os valores seguem a mesma base financeira do resumo da
        carteira. O principal vencido operacional considera contratos em atraso;
        pagamentos conciliados, cancelamentos e conferências são exibidos
        separadamente.
      </p>
    </div>
  );
}
