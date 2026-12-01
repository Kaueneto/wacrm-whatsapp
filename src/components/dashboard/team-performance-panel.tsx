'use client';

import { useEffect, useMemo, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { BarChart3, Medal, RefreshCw, UsersRound } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { browserTimeZone, type OverviewRange } from '@/lib/dashboard/overview';
import {
  performanceMetrics,
  performanceValue,
  rankPerformance,
  type PerformanceMetric,
  type TeamPerformance,
} from '@/lib/dashboard/team-performance';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { initialsOf } from './initials';
import { useFormatDuration } from './use-format-duration';
import { Skeleton } from './skeleton';

export function TeamPerformancePanel({ range }: { range: OverviewRange }) {
  const [loaded, setLoaded] = useState<TeamPerformance | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let busy = false;
    const load = async () => {
      if (busy) return;
      busy = true;
      try {
        const { data, error } = await createClient()
          .rpc('team_performance', { p_days: range, p_tz: browserTimeZone() })
          .abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (error || !data) throw error || new Error('Empty performance');
        setLoaded(data as TeamPerformance);
        setFailed(false);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        busy = false;
      }
    };
    void load();
    const refresh = () => {
      if (document.visibilityState === 'visible') void load();
    };
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [range, attempt]);
  return (
    <TeamPerformanceView
      data={loaded?.days === range ? loaded : null}
      failed={failed}
      onRetry={() => {
        setFailed(false);
        setAttempt((n) => n + 1);
      }}
    />
  );
}

/** The same aggregate view is used by management and agents; scope comes from SQL. */
export function TeamPerformanceView({
  data,
  failed,
  onRetry,
}: {
  data: TeamPerformance | null;
  failed: boolean;
  onRetry: () => void;
}) {
  const t = useTranslations('Dashboard.performance');
  const format = useFormatter();
  const duration = useFormatDuration();
  const [metric, setMetric] = useState<PerformanceMetric>('attended');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const teams = useMemo(
    () => rankPerformance(data?.teams ?? [], metric),
    [data, metric]
  );
  const selected =
    teams.find((team) => team.id === selectedId) ??
    teams.find((team) =>
      team.members.some((m) => m.userId === data?.userId && m.currentMember)
    ) ??
    teams[0];
  const members = useMemo(
    () => rankPerformance(selected?.members ?? [], metric),
    [selected, metric]
  );
  const mine = members.find((m) => m.userId === data?.userId);
  const max = Math.max(
    1,
    ...teams.map((team) => performanceValue(team[metric]) ?? 0)
  );
  const show = (value: unknown, criterion: PerformanceMetric = metric) => {
    const numeric = performanceValue(value);
    return numeric === null
      ? t(criterion === 'medianMinutes' ? 'noSamples' : 'noMetric')
      : criterion === 'medianMinutes'
        ? duration(numeric)
        : format.number(numeric);
  };
  return (
    <Card
      className="min-w-0 gap-5"
      aria-label={t('title')}
      aria-busy={!data && !failed}
    >
      <CardHeader className="gap-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <CardTitle className="flex items-center gap-2">
              <BarChart3 className="text-primary size-4" />
              {t('title')}
            </CardTitle>
            <p className="text-muted-foreground mt-2 text-sm">
              {t(
                data?.scope === 'member'
                  ? 'memberScope'
                  : data?.scope === 'department'
                    ? 'departmentScope'
                    : 'accountScope'
              )}
            </p>
          </div>
          <label className="text-muted-foreground flex flex-col gap-1.5 text-xs">
            {t('criterion')}
            <select
              aria-label={t('criterion')}
              value={metric}
              onChange={(e) => setMetric(e.target.value as PerformanceMetric)}
              className="border-input bg-background text-foreground h-9 max-w-full rounded-lg border px-3 text-sm"
            >
              {performanceMetrics.map((key) => (
                <option key={key} value={key}>
                  {t(`metrics.${key}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <span>
            {t(metric === 'medianMinutes' ? 'lowerBetter' : 'higherBetter')}
          </span>
          {data && (
            <span>
              {format.dateTime(new Date(data.periodStart), {
                timeZone: data.timeZone,
                day: '2-digit',
                month: 'short',
              })}{' '}
              –{' '}
              {format.dateTime(new Date(data.generatedAt), {
                timeZone: data.timeZone,
                day: '2-digit',
                month: 'short',
              })}
            </span>
          )}
        </div>
        <p className="text-muted-foreground text-xs leading-relaxed">
          <strong className="text-foreground font-medium">
            {t(`metrics.${metric}`)}:{' '}
          </strong>
          {t(`definitionsText.${metric}`)}
        </p>
      </CardHeader>
      <CardContent className="space-y-5">
        {failed && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-3 text-sm"
          >
            <span>{t('failed')}</span>
            <Button size="sm" variant="outline" onClick={onRetry}>
              <RefreshCw className="size-3" />
              {t('retry')}
            </Button>
          </div>
        )}
        {!data ? (
          !failed && <Skeleton className="h-72" />
        ) : !teams.length ? (
          <div className="text-muted-foreground flex min-h-36 items-center justify-center gap-2 text-sm">
            <UsersRound className="size-4" />
            {t('noTeams')}
          </div>
        ) : (
          <div className="grid gap-6 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.4fr)]">
            <section className="min-w-0 space-y-3" aria-label={t('comparison')}>
              <div>
                <h3 className="text-sm font-medium">{t('comparison')}</h3>
                <p className="text-muted-foreground mt-1 text-xs">
                  {t(`metrics.${metric}`)}
                </p>
              </div>
              <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                {teams.map((team) => (
                  <button
                    type="button"
                    key={team.id}
                    aria-pressed={selected?.id === team.id}
                    onClick={() => setSelectedId(team.id)}
                    className={cn(
                      'focus-visible:outline-ring w-full rounded-lg p-3 text-left transition-colors focus-visible:outline-2',
                      selected?.id === team.id
                        ? 'bg-primary/10 ring-primary/30 ring-1'
                        : 'bg-muted/35 hover:bg-muted/60'
                    )}
                  >
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate">
                        <span className="text-muted-foreground mr-2 tabular-nums">
                          {team.rank === null ? '—' : `${team.rank}º`}
                        </span>
                        <span className="font-medium">{team.name}</span>
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums">
                        {show(team[metric])}
                      </span>
                    </div>
                    <div className="text-muted-foreground mt-1 text-xs">
                      {team.department}
                    </div>
                    <div
                      aria-hidden="true"
                      className="bg-muted mt-3 h-2 overflow-hidden rounded-full"
                    >
                      <div
                        className={cn(
                          'h-full rounded-full bg-gradient-to-r from-teal-600 to-cyan-400 motion-safe:transition-[width] motion-safe:duration-300',
                          performanceValue(team[metric]) === null && 'opacity-0'
                        )}
                        style={{
                          width: `${((performanceValue(team[metric]) ?? 0) / max) * 100}%`,
                        }}
                      />
                    </div>
                    {metric === 'medianMinutes' && (
                      <p className="text-muted-foreground mt-1.5 text-xs">
                        {t('samples', { count: team.replySamples })}
                      </p>
                    )}
                  </button>
                ))}
              </div>
            </section>
            {selected && (
              <section className="min-w-0 space-y-4" aria-label={t('ranking')}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="flex items-center gap-2 text-sm font-medium">
                      <Medal className="text-primary size-4" />
                      {t('ranking')} · {selected.name}
                    </h3>
                    <p className="text-muted-foreground mt-1 text-xs">
                      {t('rankingHint')}
                    </p>
                  </div>
                  {mine && (
                    <p className="bg-primary/10 text-primary rounded-lg px-3 py-2 text-sm font-medium">
                      {mine.rank === null
                        ? t(
                            metric === 'medianMinutes'
                              ? 'yourNoSamples'
                              : 'noMetric'
                          )
                        : t('yourPosition', { rank: mine.rank })}
                    </p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(
                    [
                      'attended',
                      'messages',
                      'closedBy',
                      'replySamples',
                    ] as const
                  ).map((key) => (
                    <div key={key} className="bg-muted/40 rounded-lg p-3">
                      <p className="text-muted-foreground text-[11px]">
                        {t(`metrics.${key}`)}
                      </p>
                      <p className="mt-1 text-lg font-semibold tabular-nums">
                        {show(selected[key], key)}
                      </p>
                    </div>
                  ))}
                </div>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead scope="col" className="w-12">
                        {t('position')}
                      </TableHead>
                      <TableHead scope="col">{t('attendant')}</TableHead>
                      <TableHead scope="col" className="text-right">
                        <span className="hidden sm:inline">
                          {t(`metrics.${metric}`)}
                        </span>
                        <span className="sm:hidden">
                          {t(metric === 'medianMinutes' ? 'time' : 'value')}
                        </span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {members.map((member) => (
                      <TableRow
                        key={member.userId}
                        className={cn(
                          member.userId === data.userId && 'bg-primary/8'
                        )}
                      >
                        <TableCell className="tabular-nums">
                          <span
                            className={cn(
                              'inline-flex size-7 items-center justify-center rounded-full',
                              member.rank === 1 && member[metric] !== 0
                                ? 'bg-amber-400/15 text-amber-600 dark:text-amber-300'
                                : 'text-muted-foreground'
                            )}
                          >
                            {member.rank === null ? '—' : `${member.rank}º`}
                          </span>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2.5">
                            <Avatar size="sm">
                              {member.avatarUrl && (
                                <AvatarImage src={member.avatarUrl} alt="" />
                              )}
                              <AvatarFallback className="text-[10px]">
                                {initialsOf(member.name || t('unnamed'))}
                              </AvatarFallback>
                            </Avatar>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-medium">
                                  {member.name || t('unnamed')}
                                </span>
                                {member.userId === data.userId && (
                                  <span className="text-primary text-xs font-semibold">
                                    {t('you')}
                                  </span>
                                )}
                              </div>
                              {!member.currentMember && (
                                <p className="text-muted-foreground text-xs">
                                  {t('former')}
                                </p>
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          <p className="font-medium">{show(member[metric])}</p>
                          {metric === 'medianMinutes' && (
                            <p className="text-muted-foreground mt-1 text-xs">
                              {t('samples', { count: member.replySamples })}
                            </p>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {!members.length && (
                  <p className="text-muted-foreground py-3 text-sm">
                    {t('noMembers')}
                  </p>
                )}
                {metric === 'closed' && selected.unassignedClosures > 0 && (
                  <p className="text-muted-foreground text-xs">
                    {t('unassignedClosures', {
                      count: selected.unassignedClosures,
                    })}
                  </p>
                )}
              </section>
            )}
          </div>
        )}
        <details className="text-muted-foreground text-xs">
          <summary className="cursor-pointer">{t('definitions')}</summary>
          <div className="mt-3 max-w-4xl space-y-2 leading-relaxed">
            {(
              [
                'attended',
                'messages',
                'replySamples',
                'medianMinutes',
                'closed',
                'closedBy',
                'attribution',
              ] as const
            ).map((key) => (
              <p key={key}>
                <strong className="text-foreground font-medium">
                  {t(`definitionLabels.${key}`)}:{' '}
                </strong>
                {t(`definitionsText.${key}`)}
              </p>
            ))}
          </div>
        </details>
      </CardContent>
    </Card>
  );
}
