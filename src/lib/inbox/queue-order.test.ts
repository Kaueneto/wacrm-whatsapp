import { expect, it } from 'vitest';
import type { Conversation } from '@/types';
import {
  orderServiceConversations,
  serviceQueuePositions,
} from './queue-order';
const c = (
  id: string,
  queued: string | null,
  patch: Partial<Conversation> = {}
): Conversation => ({
  id,
  contact_id: id,
  user_id: 'u',
  status: 'pending',
  unread_count: 0,
  created_at: '',
  updated_at: '',
  queue_entered_at: queued,
  last_message_at: '2026-11-29T12:00:00Z',
  ...patch,
});
it('preserves FIFO when a later customer sends more messages or receives a bot reply', () => {
  const first = c('first', '2026-11-29T10:00:00Z');
  const second = c('second', '2026-11-29T11:00:00Z', {
    last_message_at: '2026-11-29T15:00:00Z',
    last_inbound_at: '2026-11-29T14:59:00Z',
    last_reply_at: '2026-11-29T15:00:00Z',
  });
  const rows = [second, first];
  expect(orderServiceConversations(rows).map((x) => x.id)).toEqual([
    'first',
    'second',
  ]);
  expect(serviceQueuePositions(rows).get('second')).toBe(2);
  expect(rows[0]).toBe(second);
});
it('does not number campaign-only drafts, assigned chats or closed history', () => {
  const rows = [
    c('campaign', null),
    c('assigned', '2026-11-29T09:00:00Z', { assigned_agent_id: 'agent' }),
    c('closed', '2026-11-29T08:00:00Z', { status: 'closed' }),
    c('waiting', '2026-11-29T10:00:00Z'),
  ];
  expect([...serviceQueuePositions(rows)]).toEqual([['waiting', 1]]);
  expect(orderServiceConversations(rows)[0].id).toBe('waiting');
});
it('breaks identical timestamps deterministically and keeps positions stable through search', () => {
  const rows = [c('b', '2026-11-29T10:00:00Z'), c('a', '2026-11-29T10:00:00Z')];
  const positions = serviceQueuePositions(rows);
  const searchResults = orderServiceConversations(
    rows.filter((x) => x.id === 'b')
  );
  expect(positions.get(searchResults[0].id)).toBe(2);
});
