'use client';

import { useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  reviewBroadcastContacts,
  type BroadcastCsvContact,
} from '@/lib/broadcast-csv';

const PAGE_SIZE = 20;
export function SpreadsheetAudienceReview({
  rows,
  onChange,
}: {
  rows: BroadcastCsvContact[];
  onChange: (rows: BroadcastCsvContact[]) => void;
}) {
  const review = useMemo(() => reviewBroadcastContacts(rows), [rows]);
  const [page, setPage] = useState(0);
  const [filter, setFilter] = useState('all');
  const tableRef = useRef<HTMLDivElement>(null);
  const visible = review.rows.filter(
    (row) => filter === 'all' || row.status !== 'valid'
  );
  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const edit = (index: number, patch: Partial<BroadcastCsvContact>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1" aria-live="polite">
          <p className="text-sm font-medium">
            {review.contacts.length} contatos válidos · {review.invalid}{' '}
            inválidos · {review.duplicates} repetidos
          </p>
          <p className="text-muted-foreground text-xs">
            {rows.length} registros lidos. Edite os campos para corrigir os
            dados antes de salvar a campanha.
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs">
          Exibir
          <select
            className="bg-background border-border rounded-lg border px-2 py-2"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(0);
              if (tableRef.current) tableRef.current.scrollTop = 0;
            }}
          >
            <option value="all">Todos os registros</option>
            <option value="issues">Inválidos e repetidos</option>
          </select>
        </label>
      </div>
      <div
        ref={tableRef}
        className="border-border max-h-[560px] overflow-auto rounded-lg border"
      >
        <table className="w-full min-w-[640px] text-left text-sm">
          <caption className="sr-only">
            Contatos lidos da planilha, com edição de nome e telefone e
            resultado da validação
          </caption>
          <thead className="bg-card text-muted-foreground sticky top-0 z-10">
            <tr>
              <th scope="col" className="p-3 font-medium">
                Linha
              </th>
              <th scope="col" className="p-3 font-medium">
                Nome
              </th>
              <th scope="col" className="p-3 font-medium">
                Telefone
              </th>
              <th scope="col" className="p-3 font-medium">
                Validação
              </th>
            </tr>
          </thead>
          <tbody>
            {visible
              .slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE)
              .map((row) => (
                <tr key={row.row} className="border-border border-t align-top">
                  <td className="text-muted-foreground p-3 tabular-nums">
                    {row.row}
                  </td>
                  <td className="p-3">
                    <Input
                      aria-label={`Nome da linha ${row.row}`}
                      value={row.name ?? ''}
                      onChange={(e) =>
                        edit(row.row - 2, { name: e.target.value })
                      }
                      className="min-w-36"
                    />
                  </td>
                  <td className="p-3">
                    <Input
                      aria-label={`Telefone da linha ${row.row}`}
                      aria-invalid={row.status === 'invalid'}
                      aria-describedby={`audience-row-${row.row}`}
                      type="tel"
                      value={row.phone}
                      onChange={(e) =>
                        edit(row.row - 2, { phone: e.target.value })
                      }
                      className="min-w-48 font-mono text-xs"
                    />
                    {row.normalized && row.normalized !== row.phone && (
                      <p className="text-muted-foreground mt-1 text-xs">
                        Para envio: {row.normalized}
                      </p>
                    )}
                  </td>
                  <td className="max-w-72 p-3">
                    <span
                      className={`inline-flex rounded-md px-2 py-0.5 text-xs font-medium ${row.status === 'valid' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : row.status === 'duplicate' ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300' : 'bg-red-500/10 text-red-700 dark:text-red-300'}`}
                    >
                      {row.status === 'valid'
                        ? 'Válido'
                        : row.status === 'duplicate'
                          ? 'Repetido'
                          : 'Inválido'}
                    </span>
                    <p
                      id={`audience-row-${row.row}`}
                      className="text-muted-foreground mt-1 text-xs"
                    >
                      {row.reason}
                    </p>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
        {!visible.length && (
          <p className="text-muted-foreground p-5 text-center text-sm">
            {rows.length
              ? 'Nenhum registro com problema.'
              : 'Importe uma planilha para revisar os contatos.'}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <span className="text-muted-foreground">
          {visible.length
            ? `${current * PAGE_SIZE + 1}–${Math.min((current + 1) * PAGE_SIZE, visible.length)} de ${visible.length}`
            : '0 registros'}{' '}
          · 20 por página
        </span>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={current === 0}
            onClick={() => {
              setPage(current - 1);
              if (tableRef.current) tableRef.current.scrollTop = 0;
            }}
          >
            Anterior
          </Button>
          <span>
            Página {current + 1} de {pages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={current + 1 >= pages}
            onClick={() => {
              setPage(current + 1);
              if (tableRef.current) tableRef.current.scrollTop = 0;
            }}
          >
            Próxima
          </Button>
        </div>
      </div>
      <p className="text-muted-foreground text-xs">
        Somente contatos válidos e únicos entram no público salvo. Linhas
        inválidas e repetidas ficam fora do envio. A validação confere o
        formato, sem confirmar se o número tem WhatsApp. Etiquetas de exclusão e
        o departamento da campanha ainda podem reduzir o público no disparo.
      </p>
      <p className="text-muted-foreground text-xs">
        Espaços, parênteses e traços são opcionais. Reconhecemos o + ausente em
        números brasileiros completos que começam com 55; nos demais, informe +
        e o código do país. Nenhum país é adivinhado a partir de um número
        local.
      </p>
    </div>
  );
}
