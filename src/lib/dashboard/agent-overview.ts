import type { ActivityItem } from './types';
import type { OverviewRange } from './overview';

export interface AgentActivity {
  id: string;
  kind: 'inbound' | 'outbound' | 'resolved' | 'assigned';
  at: string;
  conversationId: string;
  name: string | null;
}
export interface AgentOverview {
  days: OverviewRange;
  timeZone: string;
  generatedAt: string;
  unit: 'hour' | 'day';
  counts: { open: number; pending: number; closed: number };
  newConversations: number;
  resolved: number;
  averageReplyMinutes: number | null;
  replySamples: number;
  waiting: number;
  oldestWaitingSince: string | null;
  windowsClosing: number;
  teamQueue: number;
  oldestQueueSince: string | null;
  series: {
    t: string;
    newConversations: number;
    resolved: number;
    averageReplyMinutes: number | null;
  }[];
  activity: AgentActivity[];
}
export function agentActivityItems(
  events: AgentActivity[],
  label: (kind: AgentActivity['kind'], name: string | null) => string
): ActivityItem[] {
  return events.map((event) => ({
    id: event.id,
    kind: 'message',
    text: label(event.kind, event.name),
    at: event.at,
    href: `/inbox?c=${event.conversationId}`,
  }));
}
