export const timelineSources = {
  all: 'Todos',
  collection: 'Régua de cobrança',
  uau: 'Atendimentos UAU',
  service: 'Atividade do atendimento',
  broadcast: 'Mensagens em massa',
  message: 'Conversas',
  note: 'Notas internas',
} as const;
export type TimelineSource = Exclude<keyof typeof timelineSources, 'all'>;
export interface CustomerTimelineItem {
  id: string;
  source: TimelineSource;
  kind: string;
  detail: Record<string, unknown>;
  created_at: string;
}
const titles: Record<string, string> = {
  first_seen: 'Contrato identificado na carteira',
  state_changed: 'Situação financeira alterada',
  stage_changed: 'Etapa da régua alterada',
  balance_changed: 'Saldo atualizado pelo UAU',
  receipt_confirmed: 'Recebimento confirmado detectado',
  receipt_reversed: 'Recebimento removido ou reduzido no UAU',
  maintenance_detected: 'Manutenção da venda detectada',
  attendance_created: 'Atendimento UAU registrado',
  attendance_closed: 'Atendimento UAU encerrado',
  opened: 'Atendimento iniciado na plataforma',
  claimed: 'Atendimento assumido',
  assigned: 'Atendimento atribuído',
  transferred: 'Atendimento transferido',
  unassigned: 'Responsável removido',
  team_changed: 'Equipe do atendimento alterada',
  pending: 'Atendimento colocado como pendente',
  resumed: 'Atendimento retomado',
  closed: 'Atendimento encerrado na plataforma',
  reopened: 'Atendimento reaberto',
  message_received: 'Mensagem recebida do cliente',
  message_sent: 'Mensagem enviada na conversa',
  broadcast_accepted: 'Mensagem em massa enviada / aceita',
  broadcast_delivered: 'Mensagem em massa entregue',
  broadcast_read: 'Mensagem em massa lida',
  broadcast_replied: 'Resposta à mensagem em massa registrada',
  note_created: 'Nota interna registrada',
};
export function timelineTitle(item: CustomerTimelineItem) {
  return titles[item.kind] ?? 'Evento registrado';
}
export function mergeCustomerTimeline(
  previous: CustomerTimelineItem[],
  incoming: CustomerTimelineItem[]
) {
  return [
    ...new Map(
      [...previous, ...incoming].map((item) => [item.id, item])
    ).values(),
  ].sort(
    (a, b) =>
      Date.parse(b.created_at) - Date.parse(a.created_at) ||
      b.id.localeCompare(a.id)
  );
}
