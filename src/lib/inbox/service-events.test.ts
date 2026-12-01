import { expect, it } from 'vitest';
import {
  mergeServiceEvents,
  threadTimeline,
  type ServiceEvent,
} from './service-events';
import type { Message } from '@/types';
const event = (id: string, sequence: number, created_at: string) =>
  ({ id, sequence, created_at, kind: 'closed' }) as ServiceEvent;
const message = (id: string, created_at: string) =>
  ({ id, created_at, sender_type: 'customer' }) as Message;
it('deduplicates polling/realtime events and keeps stable order without mutating previous state', () => {
  const old = [event('b', 2, '2026-11-30T12:01:00Z')];
  expect(
    mergeServiceEvents(old, [
      event('a', 1, '2026-11-30T12:00:00Z'),
      old[0],
    ]).map((e) => e.id)
  ).toEqual(['a', 'b']);
  expect(old).toHaveLength(1);
});
it('places internal records between messages and orders simultaneous audit events by their sequence', () => {
  const messages = [
    message('a', '2026-11-30T12:00:00Z'),
    message('c', '2026-11-30T12:02:00Z'),
  ];
  const events = [
    event('e2', 2, '2026-11-30T12:01:00Z'),
    event('e1', 1, '2026-11-30T12:01:00Z'),
  ];
  expect(threadTimeline(messages, events).map((e) => e.id)).toEqual([
    'a',
    'e1',
    'e2',
    'c',
  ]);
  expect(messages).toHaveLength(2);
  expect(threadTimeline([], [])).toEqual([]);
});
