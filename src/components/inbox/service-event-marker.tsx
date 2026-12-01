'use client';

import { useFormatter, useTranslations } from 'next-intl';
import {
  CheckCheck,
  UserRoundCheck,
  ArrowRightLeft,
  Clock3,
  RotateCcw,
  MessageSquare,
} from 'lucide-react';
import type { ServiceEvent } from '@/lib/inbox/service-events';

export function ServiceEventMarker({ event }: { event: ServiceEvent }) {
  const t = useTranslations('Inbox.serviceHistory');
  const format = useFormatter();
  const Icon =
    event.kind === 'closed'
      ? CheckCheck
      : event.kind === 'reopened'
        ? RotateCcw
        : event.kind === 'pending'
          ? Clock3
          : ['claimed', 'assigned'].includes(event.kind)
            ? UserRoundCheck
            : ['transferred', 'team_changed', 'unassigned'].includes(event.kind)
              ? ArrowRightLeft
              : MessageSquare;
  const actor = event.actor_user_id
    ? event.actor_name || t('unknownUser')
    : t('system');
  return (
    <div
      className="my-4 flex justify-center px-2"
      data-service-event={event.kind}
    >
      <div className="bg-background/75 text-muted-foreground max-w-[92%] rounded-lg px-3 py-2 text-center text-[11px] leading-relaxed sm:max-w-lg">
        <p className="flex items-center justify-center gap-1.5">
          <Icon className="size-3 shrink-0" />
          <span>
            {t(`events.${event.kind}`, {
              actor,
              agent: event.agent_name || t('unknownUser'),
              previous: event.old_agent_name || t('unknownUser'),
              team: event.team_name || t('noTeam'),
              oldTeam: event.old_team_name || t('noTeam'),
            })}
          </span>
        </p>
        <time
          dateTime={event.created_at}
          className="mt-0.5 block text-[10px] opacity-75"
        >
          {format.dateTime(new Date(event.created_at), {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })}
        </time>
      </div>
    </div>
  );
}
