import { afterEach, describe, expect, it, vi } from 'vitest';
import { customerServiceWindow, CUSTOMER_SERVICE_WINDOW_MS } from './customer-service-window';

const NOW = Date.parse('2026-11-27T17:00:00Z');

describe('customer service window', () => {
  afterEach(() => vi.useRealTimers());

  it('uses the current clock when a customer replies between presence ticks', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const presenceTick = Date.now();

    for (const elapsed of [1_000, 8_000, 14_999]) {
      vi.setSystemTime(presenceTick + elapsed);
      const reply = new Date().toISOString();
      expect(customerServiceWindow(reply)).toEqual({
        expired: false, remainingMs: CUSTOMER_SERVICE_WINDOW_MS,
      });
    }

    // The same live-clock path must still close the window at its deadline.
    const lastReply = new Date().toISOString();
    vi.advanceTimersByTime(CUSTOMER_SERVICE_WINDOW_MS);
    expect(customerServiceWindow(lastReply)).toEqual({ expired: true, remainingMs: 0 });
  });

  it.each([null, undefined, '', 'invalid', new Date(NOW + 1000).toISOString()])(
    'keeps free-form messaging closed without a valid past inbound timestamp (%s)',
    (timestamp) => {
      expect(customerServiceWindow(timestamp, NOW)).toEqual({ expired: true, remainingMs: 0 });
    },
  );

  it('closes exactly 24 hours after the last customer message', () => {
    const timestamp = new Date(NOW - CUSTOMER_SERVICE_WINDOW_MS).toISOString();
    expect(customerServiceWindow(timestamp, NOW - 1)).toEqual({ expired: false, remainingMs: 1 });
    expect(customerServiceWindow(timestamp, NOW)).toEqual({ expired: true, remainingMs: 0 });
    expect(customerServiceWindow(timestamp, NOW + 1)).toEqual({ expired: true, remainingMs: 0 });
  });

  it('opens a fresh window when the customer replies', () => {
    expect(customerServiceWindow(new Date(NOW).toISOString(), NOW)).toEqual({
      expired: false, remainingMs: CUSTOMER_SERVICE_WINDOW_MS,
    });
  });
});
