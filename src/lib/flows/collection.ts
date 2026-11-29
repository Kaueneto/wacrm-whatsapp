export const MAX_COLLECTION_MESSAGES = 30;
export const MAX_COLLECTION_CHARACTERS = 12000;
export const WAITING_NODE_TYPES = new Set([
  'send_buttons',
  'send_list',
  'collect_input',
  'collect_file',
  'collect_messages',
]);

export interface InactivityConfig {
  enabled: boolean;
  reminder_minutes: number;
  close_minutes: number;
  reminder_text: string;
  close_text: string;
}

export const DEFAULT_INACTIVITY: InactivityConfig = {
  enabled: true,
  reminder_minutes: 2,
  close_minutes: 5,
  reminder_text: 'Você ainda está aí? Pode continuar seu atendimento por aqui.',
  close_text:
    'Encerramos este atendimento por falta de resposta. Quando precisar, envie uma nova mensagem.',
};

export function validInactivity(value: unknown): boolean {
  if (value === undefined) return true;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const cfg = value as Partial<InactivityConfig>;
  if (cfg.enabled === false) return true;
  return (
    cfg.enabled === true &&
    Number.isInteger(cfg.reminder_minutes) &&
    Number.isInteger(cfg.close_minutes) &&
    cfg.reminder_minutes! >= 1 &&
    cfg.close_minutes! > cfg.reminder_minutes! &&
    cfg.close_minutes! <= 1380 &&
    typeof cfg.reminder_text === 'string' &&
    !!cfg.reminder_text.trim() &&
    cfg.reminder_text.length <= 1024 &&
    typeof cfg.close_text === 'string' &&
    !!cfg.close_text.trim() &&
    cfg.close_text.length <= 1024
  );
}

export function collectionDoneId(token: string): string {
  return `collect_done:${token}`;
}
export function isCollectionDone(
  message: { kind: string; text?: string; reply_id?: string },
  token: string,
  keyword: string
): boolean {
  return message.kind === 'interactive_reply'
    ? message.reply_id === collectionDoneId(token)
    : message.kind === 'text' &&
        !!keyword.trim() &&
        message.text?.trim().toLocaleLowerCase() ===
          keyword.trim().toLocaleLowerCase();
}

export function interpolateCollectionText(
  template: string,
  vars: Record<string, unknown>
) {
  return template.replace(/\{\{vars\.([a-zA-Z0-9_]+)\}\}/g, (_, key: string) =>
    vars[key] == null ? '' : String(vars[key])
  );
}
