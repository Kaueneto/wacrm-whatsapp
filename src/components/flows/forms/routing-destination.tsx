'use client';

import { useTranslations } from 'next-intl';
import { useRoutingCatalog } from '../routing-catalog';

export function RoutingDestination({
  teamId,
  departmentId: selectedDepartment = '',
  onChange,
  required = false,
}: {
  teamId: string;
  departmentId?: string;
  onChange: (teamId: string, departmentId: string) => void;
  required?: boolean;
}) {
  const t = useTranslations('Flows.builder.form');
  const { organization: resource, roster } = useRoutingCatalog();
  const organization = resource.data;
  const savedTeam = organization?.teams.find((team) => team.id === teamId);
  const departmentId = savedTeam?.department_id || selectedDepartment;
  const teams =
    organization?.teams.filter((team) => team.department_id === departmentId) ??
    [];
  const selectClass =
    'border-input bg-background h-9 w-full rounded-md border px-3 text-sm';
  const placeholder = !organization
    ? resource.error
      ? 'routingLoadError'
      : 'routingLoading'
    : 'routingChooseDepartment';

  return (
    <div className="space-y-3">
      <label className="block space-y-1 text-xs">
        <span>{t('routingDepartment')}</span>
        <select
          className={selectClass}
          disabled={!organization}
          value={departmentId}
          onChange={(event) => {
            onChange('', event.target.value);
          }}
        >
          <option value="">{t(placeholder)}</option>
          {organization?.departments.map((department) => (
            <option key={department.id} value={department.id}>
              {department.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block space-y-1 text-xs">
        <span>{t('routingDestinationTeam')}</span>
        <select
          className={selectClass}
          disabled={!organization || (!departmentId && !teamId)}
          value={teamId}
          onChange={(event) => onChange(event.target.value, departmentId)}
        >
          <option value="">
            {t(
              !organization
                ? resource.error
                  ? 'routingLoadError'
                  : 'routingLoading'
                : departmentId || required
                  ? 'aiChooseTeam'
                  : 'routingKeepTeam'
            )}
          </option>
          {teams.map((team) => (
            <option key={team.id} value={team.id}>
              {team.name}
            </option>
          ))}
          {teamId && !savedTeam && (
            <option value={teamId}>
              {t(
                organization
                  ? 'routingUnavailable'
                  : resource.error
                    ? 'routingLoadError'
                    : 'routingLoading'
              )}
            </option>
          )}
        </select>
      </label>
      {organization && departmentId && teams.length === 0 && (
        <p role="note" className="text-muted-foreground text-xs">
          {t('routingNoTeams')}
        </p>
      )}
      <button
        type="button"
        className="text-muted-foreground hover:text-foreground text-xs underline"
        onClick={() => {
          resource.retry();
          roster.retry();
        }}
      >
        {t('routingRefresh')}
      </button>
    </div>
  );
}
