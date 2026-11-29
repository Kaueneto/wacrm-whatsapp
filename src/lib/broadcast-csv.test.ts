import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  campaignContactsCsvTemplate,
  parseBroadcastAudienceFile,
  parseBroadcastCsv,
  reviewBroadcastContacts,
} from './broadcast-csv';

describe('parseBroadcastCsv', () => {
  it('marks Brazilian mobile aliases as duplicates even with different names', () => {
    const result = reviewBroadcastContacts([
      { phone: '+5562998765432', name: 'Planilha' },
      { phone: '+556298765432', name: 'WhatsApp' },
    ]);
    expect(result.contacts).toEqual([
      { phone: '+5562998765432', name: 'Planilha' },
    ]);
    expect(result.rows[1]).toMatchObject({
      status: 'duplicate',
      normalized: '+556298765432',
    });
  });
  it('parses phone + name into the audience shape', () => {
    const result = parseBroadcastCsv(
      `phone,name
+15551230000,Ada
+15559990000,Grace`
    );

    expect(result).toEqual({
      ok: true,
      duplicates: 0,
      invalid: 0,
      contacts: [
        { phone: '+15551230000', name: 'Ada' },
        { phone: '+15559990000', name: 'Grace' },
      ],
    });
  });

  it('omits name when the column is absent', () => {
    const result = parseBroadcastCsv(`phone\n+15551230000`);
    expect(result).toEqual({
      ok: true,
      duplicates: 0,
      invalid: 0,
      contacts: [{ phone: '+15551230000' }],
    });
  });

  it('drops the extra columns the importer understands', () => {
    const result = parseBroadcastCsv(
      `phone,name,email,company,tags
+15551230000,Ada,ada@example.com,Analytical Engines,"VIP, Lead"`
    );
    expect(result).toEqual({
      ok: true,
      duplicates: 0,
      invalid: 0,
      contacts: [{ phone: '+15551230000', name: 'Ada' }],
    });
  });

  it('tolerates any column order', () => {
    const result = parseBroadcastCsv(`name,phone\nAda,+15551230000`);
    expect(result).toEqual({
      ok: true,
      duplicates: 0,
      invalid: 0,
      contacts: [{ phone: '+15551230000', name: 'Ada' }],
    });
  });

  // The downstream upsert inserts against UNIQUE (account_id,
  // phone_normalized) (migration 022). If two spellings of one number
  // both reached it, the whole broadcast would die on a 23505 — so
  // collapsing them here is the fix, not a nicety.
  it('collapses differently-formatted spellings of the same number', () => {
    const result = parseBroadcastCsv(
      `phone,name
+1 (555) 123-0000,Ada
+1-555-123-0000,Ada Again`
    );

    expect(result).toEqual({
      ok: true,
      duplicates: 1,
      invalid: 0,
      contacts: [{ phone: '+15551230000', name: 'Ada' }],
    });
  });

  // A national-format number has no country code, so Meta reads its
  // leading digits as one: "4155551212" (US) is delivered to +41
  // (Switzerland). Reject numbers without a clear international prefix.
  it('reports ambiguous national-format phones as invalid', () => {
    const result = parseBroadcastCsv(
      `phone,name
4155551212,National US
+14155551212,Ada
9876543210,National IN`
    );

    expect(result).toEqual({
      ok: true,
      duplicates: 0,
      invalid: 2,
      contacts: [{ phone: '+14155551212', name: 'Ada' }],
    });
  });

  it('adds + to complete Brazilian numbers and deduplicates mixed formats', () => {
    expect(
      parseBroadcastCsv(`phone,name
55 (62) 98558-2600,Ana
+5562985582600,Repeated
556232221234,Bruno
55985582600,Local Brazilian number with area code 55`)
    ).toEqual({
      ok: true,
      duplicates: 1,
      invalid: 1,
      contacts: [
        { phone: '+5562985582600', name: 'Ana' },
        { phone: '+556232221234', name: 'Bruno' },
      ],
    });
  });

  it('reports no_valid_rows when every number lacks a country code', () => {
    expect(parseBroadcastCsv(`phone,name\n4155551212,Ada`)).toEqual({
      ok: false,
      error: 'no_valid_rows',
    });
  });

  it('reports a missing phone header distinctly from an empty file', () => {
    expect(parseBroadcastCsv(`name,email\nAda,ada@example.com`)).toEqual({
      ok: false,
      error: 'missing_phone_column',
    });
    // No header at all reads the same way — there is no `phone` column.
    expect(parseBroadcastCsv('')).toEqual({
      ok: false,
      error: 'missing_phone_column',
    });
  });

  it('reports no_valid_rows when the header is good but no number is', () => {
    expect(parseBroadcastCsv(`phone,name\n,Ada\n"",Grace`)).toEqual({
      ok: false,
      error: 'no_valid_rows',
    });
  });

  it('handles CRLF line endings and a trailing newline', () => {
    const result = parseBroadcastCsv(
      'phone,name\r\n+15551230000,Ada\r\n+15559990000,Grace\r\n'
    );
    expect(result).toEqual({
      ok: true,
      duplicates: 0,
      invalid: 0,
      contacts: [
        { phone: '+15551230000', name: 'Ada' },
        { phone: '+15559990000', name: 'Grace' },
      ],
    });
  });
});

describe('campaign contacts files', () => {
  it('imports a populated Portuguese CSV template and preserves the contact name', async () => {
    const template = campaignContactsCsvTemplate('pt-BR');
    expect(template).toContain('phone;name');
    const filled = template.replace(
      '+55 (DDD) XXXXX-XXXX;Alex Silva',
      '+5562999990123;"Ana, Nunes"'
    );

    await expect(
      parseBroadcastAudienceFile(new File([filled], 'contatos.CSV'))
    ).resolves.toEqual({
      ok: true,
      contacts: [{ phone: '+5562999990123', name: 'Ana, Nunes' }],
      duplicates: 0,
      invalid: 0,
    });
  });

  it('reads the downloadable Excel template without importing its placeholder as a recipient', async () => {
    const template = readFileSync('public/templates/campaign-contacts.xlsx');
    const file = new File([new Uint8Array(template)], 'contatos.xlsx');
    await expect(parseBroadcastAudienceFile(file)).resolves.toEqual({
      ok: false,
      error: 'no_valid_rows',
    });
  });

  it('reports damaged workbooks and unsupported formats', async () => {
    await expect(
      parseBroadcastAudienceFile(new File(['broken'], 'contatos.xlsx'))
    ).resolves.toEqual({ ok: false, error: 'unreadable_file' });
    await expect(
      parseBroadcastAudienceFile(new File(['irrelevant'], 'contatos.xls'))
    ).resolves.toEqual({ ok: false, error: 'unsupported_format' });
  });
});

describe('spreadsheet audience review', () => {
  it('retains rejected and duplicate rows with raw values and canonical valid phones', () => {
    const review = reviewBroadcastContacts([
      { phone: '55 (62) 99999-0001', name: 'Ana' },
      { phone: '+5562999990001', name: 'Duplicada' },
      { phone: '62999990002', name: 'Sem país' },
      { phone: '+5562123', name: 'Incompleto' },
      { phone: '+1 (415) 555-1212', name: 'Exterior' },
      { phone: '', name: 'Sem telefone' },
    ]);
    expect(review.rows).toHaveLength(6);
    expect(review.contacts).toEqual([
      { phone: '+5562999990001', name: 'Ana' },
      { phone: '+14155551212', name: 'Exterior' },
    ]);
    expect(review.invalid).toBe(3);
    expect(review.duplicates).toBe(1);
    expect(review.rows[1].reason).toContain('linha 2');
    expect(review.rows[2]).toMatchObject({
      phone: '62999990002',
      status: 'invalid',
      normalized: null,
    });
    expect(review.rows[3].reason).toContain('brasileiro');
  });
  it('lets an all-invalid import be repaired, and recalculates duplicates after an edit', () => {
    const parsed = parseBroadcastCsv('phone;name\n62999990001;Ana\n;Bia', true);
    expect(parsed).toMatchObject({
      ok: false,
      error: 'no_valid_rows',
      rows: [
        { phone: '62999990001', name: 'Ana' },
        { phone: '', name: 'Bia' },
      ],
    });
    const fixed = reviewBroadcastContacts([
      { phone: '+5562999990001', name: 'Ana' },
      { phone: '+5562999990001', name: 'Bia' },
    ]);
    expect(fixed.contacts).toHaveLength(1);
    const edited = reviewBroadcastContacts(
      fixed.rows.map((r, i) => ({
        ...r,
        phone: i === 1 ? '+5562999990002' : r.phone,
      }))
    );
    expect(edited.contacts).toHaveLength(2);
    expect(edited.duplicates).toBe(0);
  });
  it('keeps all 500 records for paginated review rather than truncating the audience', async () => {
    const lines = Array.from(
      { length: 500 },
      (_, i) => '55629' + String(99000000 + i) + ';Contato ' + i
    );
    const file = new File(['phone;name\n' + lines.join('\n')], '500.csv');
    const parsed = await parseBroadcastAudienceFile(file, true);
    expect(parsed).toMatchObject({ ok: true, invalid: 0, duplicates: 0 });
    if (!parsed.ok) throw new Error('Unexpected import failure');
    expect(parsed.rows).toHaveLength(500);
    expect(parsed.contacts).toHaveLength(500);
    expect(parsed.rows?.[499].name).toBe('Contato 499');
  });
});
