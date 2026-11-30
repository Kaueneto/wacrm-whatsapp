import type { OpenPosition } from './portfolio-types';

/** Validated against the UAU screen export: 0 = Normal, 1 = Em recebimento. */
export function knownInstallmentStatus(status: number | null): boolean {
  return status === 0 || status === 1;
}

/** Other codes remain subject to review, without inferring payment or overdue. */
export function installmentReviewReason(
  positions: OpenPosition[]
): string | null {
  const flagged = positions.filter((p) => !knownInstallmentStatus(p.status));
  if (!flagged.length) return null;
  const statuses = [
    ...new Set(flagged.map((p) => p.status ?? 'não informado')),
  ];
  const examples = flagged
    .slice(0, 5)
    .map(
      (p) =>
        `${p.typeCode ?? p.key.split('_')[0]} ${p.number ?? p.key.split('_')[1]}/${p.generalNumber ?? p.key.split('_')[2]}`
    );
  return `Conferência gerada pela integração: ${flagged.length} parcela(s) com ContasReceber.Status_prc = ${statuses.join(', ')}. Status reconhecidos: 0 = Normal; 1 = Em recebimento. Parcelas: ${examples.join(', ')}${flagged.length > 5 ? ', …' : ''}. Esse código ainda precisa de validação e, isoladamente, não comprova recebimento nem atraso.`;
}
