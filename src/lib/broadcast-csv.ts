/**
 * Spreadsheet contacts → broadcast audience.
 *
 * The broadcast wizard's file audience needs a
 * `{ phone, name }[]` list, which is a narrower shape than the
 * contacts importer's. Rather than re-parse, this reuses the shared
 * `parseContactCsv` + `dedupeByPhone` so a CSV that imports cleanly on
 * the Contacts page also broadcasts cleanly (issue #512).
 *
 * De-duplication happens HERE, on the normalized number, because the
 * downstream contact upsert inserts against a UNIQUE index on
 * (account_id, phone_normalized) (migration 022). Two spellings of the
 * same number in one file ("+1 555-0100" and "15550100") would
 * otherwise reach that index as separate inserts and fail the whole
 * broadcast with a constraint error.
 *
 * Pure and unit-tested: the wizard is a client component and
 * `vitest.config.ts` runs `environment: "node"` with no jsdom, so the
 * logic has to live outside the component to be testable.
 */

import {
  contactPhoneKey,
  parseInternationalPhone,
} from '@/lib/whatsapp/phone-utils';
import {
  decodeContactCsv,
  parseContactCsv,
} from '@/lib/contacts/parse-contact-csv';

/** The shape the wizard hands to `createAndSendBroadcast`. */
export interface BroadcastCsvContact {
  phone: string;
  name?: string;
}

export interface ReviewedAudienceRow extends BroadcastCsvContact {
  row: number;
  status: 'valid' | 'invalid' | 'duplicate';
  normalized: string | null;
  reason: string;
}

/** Format validation only: this does not check whether a number has WhatsApp. */
export function reviewBroadcastContacts(source: BroadcastCsvContact[]) {
  const seen = new Map<string, number>();
  const contacts: BroadcastCsvContact[] = [];
  const rows: ReviewedAudienceRow[] = source.map((item, index) => {
    const compact = item.phone.trim().replace(/[\s().-]/g, '');
    const completeBrazil = /^55[1-9]\d[1-9]\d{7,8}$/.test(compact);
    const candidate = completeBrazil ? `+${compact}` : compact;
    const digits = parseInternationalPhone(candidate);
    let reason = '';
    if (!compact) reason = 'Telefone não informado.';
    else if (!candidate.startsWith('+'))
      reason =
        'Informe +, código do país e telefone com DDD. Ex.: +55 62 99999-0000.';
    else if (
      /^\+55\d*$/.test(candidate) &&
      !/^\+55[1-9]\d[1-9]\d{7,8}$/.test(candidate)
    )
      reason =
        'Número brasileiro incompleto ou inválido. Use +55, DDD e 8 ou 9 dígitos.';
    else if (!digits)
      reason =
        'Formato inválido. Use + e de 8 a 15 dígitos; espaços, parênteses e traços são aceitos.';
    if (reason)
      return {
        ...item,
        row: index + 2,
        status: 'invalid',
        normalized: null,
        reason,
      };
    const normalized = `+${digits}`;
    const key = contactPhoneKey(normalized);
    const previous = seen.get(key);
    if (previous !== undefined)
      return {
        ...item,
        row: index + 2,
        status: 'duplicate',
        normalized,
        reason: `Telefone repetido na linha ${previous}. Apenas a primeira ocorrência entra no público.`,
      };
    seen.set(key, index + 2);
    contacts.push(
      item.name?.trim()
        ? { phone: normalized, name: item.name.trim() }
        : { phone: normalized }
    );
    return {
      ...item,
      row: index + 2,
      status: 'valid',
      normalized,
      reason: completeBrazil
        ? 'Prefixo + reconhecido e adicionado ao número brasileiro.'
        : 'Formato internacional válido.',
    };
  });
  return {
    rows,
    contacts,
    invalid: rows.filter((r) => r.status === 'invalid').length,
    duplicates: rows.filter((r) => r.status === 'duplicate').length,
  };
}

export type BroadcastCsvError =
  /** No `phone` header — the one column we can't work without. */
  | 'missing_phone_column'
  /** Header was fine, but not one row carried a usable number. */
  | 'no_valid_rows';

export type ParseBroadcastCsvResult =
  | {
      ok: true;
      contacts: BroadcastCsvContact[];
      /** Rows dropped as same-number repeats. */
      duplicates: number;
      /**
       * Rows dropped because the number is blank, incomplete or lacks a
       * clear international prefix.
       */
      invalid: number;
      rows?: BroadcastCsvContact[];
    }
  | { ok: false; error: BroadcastCsvError; rows?: BroadcastCsvContact[] };

export function parseBroadcastCsv(
  text: string,
  includeRows = false
): ParseBroadcastCsvResult {
  const { rows, hasPhoneColumn } = parseContactCsv(text);
  if (!hasPhoneColumn) return { ok: false, error: 'missing_phone_column' };
  return validateContacts(rows, includeRows);
}

function validateContacts(
  rows: BroadcastCsvContact[],
  includeRows = false
): ParseBroadcastCsvResult {
  const { contacts, duplicates, invalid } = reviewBroadcastContacts(rows);
  const details = includeRows
    ? { rows: rows.map(({ phone, name }) => ({ phone, name })) }
    : {};
  if (contacts.length === 0)
    return { ok: false, error: 'no_valid_rows', ...details };

  return {
    ok: true,
    // Drop email/company/tags: the broadcast audience only addresses
    // people, and `name` is the sole field template variables can map.
    contacts,
    duplicates,
    invalid,
    ...details,
  };
}

export function campaignContactsCsvTemplate(locale: string): string {
  const hasDecimalComma = new Intl.NumberFormat(locale)
    .formatToParts(1.1)
    .some((part) => part.type === 'decimal' && part.value === ',');
  const separator = hasDecimalComma ? ';' : ',';
  return `\uFEFFphone${separator}name\r\n+55 (DDD) XXXXX-XXXX${separator}Alex Silva\r\n`;
}

export async function parseBroadcastAudienceFile(
  file: File,
  includeRows = false
): Promise<
  | ParseBroadcastCsvResult
  | { ok: false; error: 'unsupported_format' | 'unreadable_file' }
> {
  const extension = file.name.split('.').pop()?.toLowerCase();
  try {
    if (extension === 'csv') {
      return parseBroadcastCsv(
        decodeContactCsv(await file.arrayBuffer()),
        includeRows
      );
    }
    if (extension !== 'xlsx') return { ok: false, error: 'unsupported_format' };

    const { readSheet } = await import('read-excel-file/universal');
    const [header = [], ...data] = await readSheet(file);
    const text = (value: unknown) =>
      typeof value === 'string' ? value.trim() : '';
    const columns = header.map((value) => text(value).toLowerCase());
    const phone = columns.indexOf('phone');
    if (phone === -1) return { ok: false, error: 'missing_phone_column' };
    const name = columns.indexOf('name');
    return validateContacts(
      data
        .filter((row) => row.some((value) => value != null && value !== ''))
        .map((row) => {
          const value = row[phone];
          return {
            phone:
              typeof value === 'number' && Number.isSafeInteger(value)
                ? String(value)
                : text(value).replace(/^'/, '').trim(),
            name: text(row[name]) || undefined,
          };
        }),
      includeRows
    );
  } catch {
    return { ok: false, error: 'unreadable_file' };
  }
}
