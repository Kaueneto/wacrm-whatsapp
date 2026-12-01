import type { SupabaseClient } from '@supabase/supabase-js';
import type { UauRead } from '@/lib/uau/client';
import { UauError } from '@/lib/uau/client';
import { normalizeAttendances } from '@/lib/uau/attendance-normalize';
import type { UauAttendance } from '@/lib/uau/finance-types';
import { attendanceCategoryGroups } from './attendance-categories';

/** Only server callers with the service role can persist ERP snapshots. */
export async function saveCustomerAttendances(
  db: SupabaseClient,
  accountId: string,
  revision: string,
  personId: number,
  attemptedAt: string,
  attendances: UauAttendance[] | null
) {
  const { error } = await db.rpc('save_uau_customer_attendances', {
    p_account: accountId,
    p_revision: revision,
    p_person: personId,
    p_attempted_at: attemptedAt,
    p_attendances: attendances,
    p_categories:
      attendances === null ? null : attendanceCategoryGroups(attendances),
  });
  if (error)
    throw new UauError(
      'Não foi possível salvar o histórico de atendimentos. Confira a migration 126.',
      503
    );
}

/** The worker owns bulk refreshes; opening a filter must never call this. */
export async function syncCustomerAttendances(
  db: SupabaseClient,
  read: UauRead,
  accountId: string,
  revision: string,
  personIds: number[],
  progress: () => Promise<void>
) {
  const ids = [
    ...new Set(personIds.filter((id) => Number.isSafeInteger(id) && id > 0)),
  ];
  for (let offset = 0; offset < ids.length; offset += 3) {
    await progress();
    await Promise.all(
      ids.slice(offset, offset + 3).map(async (id) => {
        const attemptedAt = new Date().toISOString();
        let attendances: UauAttendance[] | null;
        try {
          attendances = normalizeAttendances(
            await read('Atendimento/ConsultarAtendimentoPorPessoa', {
              codigo_pessoa: id,
            })
          );
        } catch {
          attendances = null;
        }
        // Failed lookups preserve the last successful snapshot in the database.
        await saveCustomerAttendances(
          db,
          accountId,
          revision,
          id,
          attemptedAt,
          attendances
        );
      })
    );
  }
}
