'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { Clock3, Hourglass, MessageSquare, UsersRound } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  agentActivityItems,
  type AgentOverview,
} from '@/lib/dashboard/agent-overview';
import {
  browserTimeZone,
  DEFAULT_OVERVIEW_RANGE,
  type OverviewRange,
} from '@/lib/dashboard/overview';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { BarChart } from '@/components/tremor/bar-chart';
import { ActivityFeed } from './activity-feed';
import { OverviewRangeControl } from './overview-range-control';
import { Skeleton } from './skeleton';
import { TeamPerformancePanel } from './team-performance-panel';
import { EmptyState } from './empty-state';
import { useFormatDuration } from './use-format-duration';
import motion from '@/components/ui/surface-motion.module.css';

export function AgentDashboard() {
  const t = useTranslations('Dashboard.agent');
  const common = useTranslations('Dashboard');
  const format = useFormatter();
  const duration = useFormatDuration();
  const [range, setRange] = useState<OverviewRange>(DEFAULT_OVERVIEW_RANGE);
  const [loaded, setLoaded] = useState<AgentOverview | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const data = loaded?.days === range ? loaded : null;

  useEffect(() => {
    const controller = new AbortController();
    let busy = false;
    async function load() {
      if (busy) return;
      busy = true;
      try {
        const { data, error } = await createClient()
          .rpc('agent_dashboard', {
            p_days: range,
            p_tz: browserTimeZone(),
          })
          .abortSignal(controller.signal);
        if (controller.signal.aborted) return;
        if (error || !data) throw error || new Error('Empty dashboard');
        setLoaded(data as AgentOverview);
        setFailed(false);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        busy = false;
        if (!controller.signal.aborted) setNow(Date.now());
      }
    }
    void load();
    const refresh = () => {
      if (document.visibilityState === 'visible') void load();
    };
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [range, attempt]);

  const activity = useMemo(
    () =>
      data
        ? agentActivityItems(data.activity, (kind, name) =>
            t(`activity.${kind}`, { name: name || t('unknown') })
          )
        : null,
    [data, t]
  );
  const chart = (data?.series ?? []).map((point) => ({
    label: format.dateTime(new Date(point.t), {
      timeZone: data?.timeZone,
      ...(data?.unit === 'hour'
        ? { hour: '2-digit' as const }
        : { day: 'numeric' as const, month: 'short' as const }),
    }),
    [t('new')]: point.newConversations,
    [t('resolved')]: point.resolved,
    [t('average')]: point.averageReplyMinutes,
  }));
  const oldest = (since: string | null | undefined) =>
    since
      ? t('oldest', {
          time: duration(Math.max(0, (now - Date.parse(since)) / 60000)),
        })
      : t('nobodyWaiting');
  const metric = (
    label: string,
    value: string | number | null | undefined,
    hint: string,
    href?: string
  ) => {
    const body = (
      <Card size="sm" className={`${motion.surface} h-full gap-2`}>
        <CardContent className="space-y-2">
          <p className="text-muted-foreground text-xs font-medium">{label}</p>
          {value == null ? (
            <Skeleton className="h-8 w-20" />
          ) : (
            <p className="text-2xl font-semibold tabular-nums">
              {typeof value === 'number' ? format.number(value) : value}
            </p>
          )}
          <p className="text-muted-foreground text-xs">{hint}</p>
        </CardContent>
      </Card>
    );
    return href ? (
      <Link
        key={label}
        href={href}
        className="focus-visible:outline-ring rounded-xl focus-visible:outline-2"
      >
        {body}
      </Link>
    ) : (
      <div key={label}>{body}</div>
    );
  };

  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {t('title')}
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {t('description')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <OverviewRangeControl range={range} onRangeChange={setRange} />
          <Button nativeButton={false} render={<Link href="/inbox" />}>
            {common('overview.queue.openInbox')}
          </Button>
        </div>
      </header>
      {failed ? (
        <div
          className="border-destructive/30 flex flex-wrap items-center gap-3 rounded-xl border p-4"
          role="alert"
        >
          <p>{common('overview.loadFailed')}</p>
          <Button
            variant="outline"
            onClick={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          >
            {common('overview.retry')}
          </Button>
        </div>
      ) : (
        <>
          <div
            className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
            aria-busy={!data}
          >
            {(['open', 'pending', 'closed'] as const).map((status) =>
              metric(
                common(`support.${status}`),
                data?.counts[status],
                t('currentMine'),
                `/inbox?filter=${status}&assignee=mine`
              )
            )}
            {metric(t('new'), data?.newConversations, t('newHint'))}
            {metric(
              t('average'),
              data
                ? data.averageReplyMinutes == null
                  ? t('noSamples')
                  : duration(data.averageReplyMinutes)
                : null,
              data
                ? t('samples', { count: data.replySamples })
                : t('averageHint')
            )}
            {metric(
              t('resolved'),
              data?.resolved,
              t('resolvedHint'),
              '/inbox?filter=closed&assignee=mine'
            )}
          </div>
          <div className="grid gap-3 lg:grid-cols-3">
            {[
              {
                label: t('waiting'),
                value: data?.waiting,
                hint: oldest(data?.oldestWaitingSince),
                href: '/inbox?filter=waiting&assignee=mine',
                Icon: MessageSquare,
              },
              {
                label: t('teamQueue'),
                value: data?.teamQueue,
                hint: oldest(data?.oldestQueueSince),
                href: '/inbox?filter=unassigned',
                Icon: UsersRound,
              },
              {
                label: t('windows'),
                value: data?.windowsClosing,
                hint: t('windowsHint'),
                href: '/inbox?filter=expiring&assignee=mine',
                Icon: Hourglass,
              },
            ].map(({ label, value, hint, href, Icon }) => (
              <Link
                key={label}
                href={href}
                className={`${motion.surface} bg-card ring-foreground/10 hover:bg-muted/50 focus-visible:outline-ring flex items-center gap-3 rounded-xl p-4 ring-1 focus-visible:outline-2`}
              >
                <span className="bg-primary/10 text-primary rounded-lg p-2">
                  <Icon className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {label}{' '}
                    <span className="ml-1 font-semibold tabular-nums">
                      {value == null ? '—' : format.number(value)}
                    </span>
                  </p>
                  <p className="text-muted-foreground mt-1 text-xs">
                    {data ? hint : '—'}
                  </p>
                </div>
              </Link>
            ))}
          </div>
          <TeamPerformancePanel range={range} />
          <div className="grid gap-4 xl:grid-cols-2">
            <Card className={motion.surface}>
              <CardHeader>
                <CardTitle>{t('evolution')}</CardTitle>
                <CardDescription>{t('evolutionHint')}</CardDescription>
              </CardHeader>
              <CardContent>
                {!data ? (
                  <Skeleton className="h-60" />
                ) : (
                  <BarChart
                    className="h-60"
                    data={chart}
                    index="label"
                    categories={[t('new'), t('resolved')]}
                    colors={['teal', 'violet']}
                    valueFormatter={(n) => format.number(n)}
                    yAxisWidth={32}
                  />
                )}
              </CardContent>
            </Card>
            <Card className={motion.surface}>
              <CardHeader>
                <CardTitle>{t('average')}</CardTitle>
                <CardDescription>{t('averageHint')}</CardDescription>
              </CardHeader>
              <CardContent>
                {!data ? (
                  <Skeleton className="h-60" />
                ) : data.replySamples === 0 ? (
                  <EmptyState
                    icon={Clock3}
                    title={t('noSamples')}
                    hint={t('samplesHint')}
                    className="min-h-60"
                  />
                ) : (
                  <BarChart
                    className="h-60"
                    data={chart}
                    index="label"
                    categories={[t('average')]}
                    colors={['teal']}
                    showLegend={false}
                    valueFormatter={duration}
                    yAxisWidth={64}
                  />
                )}
              </CardContent>
            </Card>
          </div>
          <ActivityFeed items={activity} loading={!data} />
        </>
      )}
    </section>
  );
}
