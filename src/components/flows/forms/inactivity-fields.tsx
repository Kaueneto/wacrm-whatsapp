'use client';
import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import {
  DEFAULT_INACTIVITY,
  type InactivityConfig,
} from '@/lib/flows/collection';
import { TextRow } from './fields';

export function InactivityFields({
  value,
  onChange,
}: {
  value: unknown;
  onChange: (value: InactivityConfig) => void;
}) {
  const t = useTranslations('Flows.builder.form');
  const cfg =
    value && typeof value === 'object'
      ? ({ ...DEFAULT_INACTIVITY, ...value } as InactivityConfig)
      : { ...DEFAULT_INACTIVITY, enabled: false };
  return (
    <fieldset className="mt-4 space-y-3 rounded-md border p-3">
      <label className="flex items-center gap-2 text-xs font-medium">
        <input
          type="checkbox"
          checked={cfg.enabled}
          onChange={(event) =>
            onChange({ ...cfg, enabled: event.target.checked })
          }
        />
        {t('idleEnable')}
      </label>
      {cfg.enabled && (
        <>
          <p className="text-muted-foreground text-xs">{t('idleHelp')}</p>
          <label className="block space-y-1 text-xs">
            <span>{t('idleReminderMinutes')}</span>
            <Input
              type="number"
              min={1}
              max={1379}
              value={cfg.reminder_minutes}
              onChange={(event) =>
                onChange({
                  ...cfg,
                  reminder_minutes: Number(event.target.value),
                })
              }
            />
          </label>
          <TextRow
            label={t('idleReminderText')}
            value={cfg.reminder_text}
            onChange={(reminder_text) => onChange({ ...cfg, reminder_text })}
            rows={3}
          />
          <label className="block space-y-1 text-xs">
            <span>{t('idleCloseMinutes')}</span>
            <Input
              type="number"
              min={cfg.reminder_minutes + 1}
              max={1380}
              value={cfg.close_minutes}
              onChange={(event) =>
                onChange({ ...cfg, close_minutes: Number(event.target.value) })
              }
            />
          </label>
          <TextRow
            label={t('idleCloseText')}
            value={cfg.close_text}
            onChange={(close_text) => onChange({ ...cfg, close_text })}
            rows={3}
          />
        </>
      )}
    </fieldset>
  );
}
