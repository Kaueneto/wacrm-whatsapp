import type { Conversation } from '@/types';

export function isInServiceQueue(conversation: Conversation): boolean {
  return (
    conversation.status !== 'closed' &&
    !conversation.assigned_agent_id &&
    Boolean(conversation.queue_entered_at)
  );
}
function compareQueue(a: Conversation, b: Conversation): number {
  return (
    (a.queue_entered_at ?? '').localeCompare(b.queue_entered_at ?? '') ||
    a.id.localeCompare(b.id)
  );
}
/** Rank before search/status filters: hiding another row must not change a turn. */
export function serviceQueuePositions(
  conversations: Conversation[]
): Map<string, number> {
  return new Map(
    conversations
      .filter(isInServiceQueue)
      .sort(compareQueue)
      .map((conversation, index) => [conversation.id, index + 1])
  );
}
export function orderServiceConversations(
  conversations: Conversation[]
): Conversation[] {
  return [...conversations].sort((a, b) => {
    const aQueued = isInServiceQueue(a),
      bQueued = isInServiceQueue(b);
    if (aQueued && bQueued) return compareQueue(a, b);
    if (aQueued !== bQueued) return aQueued ? -1 : 1;
    return (
      (b.last_message_at ?? '').localeCompare(a.last_message_at ?? '') ||
      a.id.localeCompare(b.id)
    );
  });
}
