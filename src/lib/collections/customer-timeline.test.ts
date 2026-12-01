import { describe, expect, it } from 'vitest';
import {
  mergeCustomerTimeline,
  timelineTitle,
  type CustomerTimelineItem,
} from './customer-timeline';
const item = (
  id: string,
  source: CustomerTimelineItem['source'],
  created_at: string
): CustomerTimelineItem => ({
  id,
  source,
  created_at,
  kind: source === 'broadcast' ? 'broadcast_delivered' : 'attendance_created',
  detail: {},
});
describe('customer timeline', () => {
  it('keeps identifiers separate between the ERP and internal events and deduplicates page overlaps', () => {
    const first = item('uau:1', 'uau', '2026-11-30T10:00:00Z');
    const second = item('service:1', 'service', '2026-11-30T11:00:00Z');
    expect(
      mergeCustomerTimeline([first], [first, second]).map((entry) => entry.id)
    ).toEqual(['service:1', 'uau:1']);
  });
  it('distinguishes delivery from an accepted send', () => {
    const delivered = item('broadcast:1', 'broadcast', '2026-11-30');
    expect(timelineTitle(delivered)).toBe('Mensagem em massa entregue');
    expect(
      timelineTitle({ ...delivered, kind: 'broadcast_accepted' })
    ).toContain('aceita');
  });
});
