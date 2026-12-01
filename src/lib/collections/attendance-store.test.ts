import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { UauRead } from '@/lib/uau/client';
import {
  saveCustomerAttendances,
  syncCustomerAttendances,
} from './attendance-store';

const record = {
  Num_atd: 1,
  DataCad_atd: '2026-11-30T09:00:00',
  CodCateg_atd: '001',
  Desc_cger: 'Acordo',
  Status_atd: 0,
};
describe('durable customer attendance refresh', () => {
  it('deduplicates customers across sales and bounds concurrency to three', async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const db = { rpc } as unknown as SupabaseClient;
    let active = 0,
      peak = 0;
    const read = vi.fn(async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 1));
      active--;
      return [record];
    }) as unknown as UauRead;
    const progress = vi.fn().mockResolvedValue(undefined);
    await syncCustomerAttendances(
      db,
      read,
      'account',
      'revision',
      [1, 1, 2, 3, 4, 5, 0],
      progress
    );
    expect(read).toHaveBeenCalledTimes(5);
    expect(peak).toBe(3);
    expect(progress).toHaveBeenCalledTimes(2);
    expect(rpc).toHaveBeenCalledWith(
      'save_uau_customer_attendances',
      expect.objectContaining({
        p_account: 'account',
        p_revision: 'revision',
        p_person: 1,
        p_categories: {
          all: [{ key: 'code:001', label: 'Acordo' }],
          open: [{ key: 'code:001', label: 'Acordo' }],
          closed: [],
        },
      })
    );
  });
  it('persists failure separately from an empty successful history and continues other clients', async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const read = vi
      .fn()
      .mockRejectedValueOnce(Error('ERP offline'))
      .mockResolvedValueOnce([]);
    await syncCustomerAttendances(
      { rpc } as unknown as SupabaseClient,
      read,
      'account',
      'revision',
      [1, 2],
      async () => {}
    );
    expect(rpc).toHaveBeenCalledWith(
      'save_uau_customer_attendances',
      expect.objectContaining({
        p_person: 1,
        p_attendances: null,
        p_categories: null,
      })
    );
    expect(rpc).toHaveBeenCalledWith(
      'save_uau_customer_attendances',
      expect.objectContaining({ p_person: 2, p_attendances: [] })
    );
  });
  it('does not continue when the worker loses ownership', async () => {
    const read = vi.fn();
    await expect(
      syncCustomerAttendances(
        {} as SupabaseClient,
        read,
        'account',
        'revision',
        [1],
        async () => {
          throw Error('Lease lost');
        }
      )
    ).rejects.toThrow('Lease lost');
    expect(read).not.toHaveBeenCalled();
  });
  it('does not pretend data was saved when the persistence layer fails', async () => {
    const rpc = vi.fn().mockResolvedValue({ error: { code: '42P01' } });
    await expect(
      saveCustomerAttendances(
        { rpc } as unknown as SupabaseClient,
        'account',
        'revision',
        1,
        new Date().toISOString(),
        []
      )
    ).rejects.toThrow('migration 126');
  });
});
