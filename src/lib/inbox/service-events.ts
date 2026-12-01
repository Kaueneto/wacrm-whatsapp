import type { Message } from '@/types';

export interface ServiceEvent {
  id: string;
  sequence: number;
  conversation_id: string;
  kind:
    | 'opened'
    | 'claimed'
    | 'assigned'
    | 'transferred'
    | 'unassigned'
    | 'team_changed'
    | 'pending'
    | 'resumed'
    | 'closed'
    | 'reopened';
  actor_user_id: string | null;
  actor_name: string | null;
  agent_id: string | null;
  agent_name: string | null;
  old_agent_name: string | null;
  team_name: string | null;
  old_team_name: string | null;
  old_status: string | null;
  status: string;
  created_at: string;
}
export type ThreadEntry =
  | { kind: 'message'; message: Message; created_at: string; id: string }
  | { kind: 'event'; event: ServiceEvent; created_at: string; id: string };

export function mergeServiceEvents(
  previous: ServiceEvent[],
  incoming: ServiceEvent[]
) {
  return [
    ...new Map(
      [...previous, ...incoming].map((event) => [event.id, event])
    ).values(),
  ].sort((a, b) => a.sequence - b.sequence);
}
export function threadTimeline(messages: Message[], events: ServiceEvent[]) {
  const entries: ThreadEntry[] = [
    ...messages.map((message) => ({
      kind: 'message' as const,
      message,
      created_at: message.created_at,
      id: message.id,
    })),
    ...events.map((event) => ({
      kind: 'event' as const,
      event,
      created_at: event.created_at,
      id: event.id,
    })),
  ];
  return entries.sort(
    (a, b) =>
      Date.parse(a.created_at) - Date.parse(b.created_at) ||
      (a.kind === 'event' && b.kind === 'event'
        ? a.event.sequence - b.event.sequence
        : a.kind === b.kind
          ? a.id.localeCompare(b.id)
          : a.kind === 'message'
            ? -1
            : 1)
  );
}
