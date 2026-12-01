import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../messages/pt.json';
import { TeamPerformanceView } from './team-performance-panel';
import type { TeamPerformance } from '@/lib/dashboard/team-performance';

it('renders older RPC results without NaN or fabricated closure counts', () => {
  const data = {
    days: 7,
    timeZone: 'America/Sao_Paulo',
    generatedAt: '2026-12-01T02:30:00Z',
    periodStart: '2026-11-25T03:00:00Z',
    userId: 'agent',
    scope: 'account',
    teams: [
      {
        id: 'team',
        name: 'Contratos',
        department: 'Comercial',
        attended: 12,
        messages: 30,
        replySamples: 15,
        closed: 8,
        medianMinutes: 2,
        unassignedClosures: 0,
        members: [],
      },
    ],
  } as unknown as TeamPerformance;
  const html = renderToStaticMarkup(
    <NextIntlClientProvider
      locale="pt"
      timeZone="America/Sao_Paulo"
      messages={messages}
    >
      <TeamPerformanceView data={data} failed={false} onRetry={() => {}} />
    </NextIntlClientProvider>
  );
  expect(html).not.toContain('NaN');
  expect(html).toContain('Na liderança');
  expect(html).not.toContain('Maior quantidade aparece primeiro');
  expect(html).toContain('role="combobox"');
  expect(html).toContain('não exige encerramento');
  expect(html).toContain('Conversas respondidas');
});
