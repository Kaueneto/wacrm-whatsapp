import { afterEach, describe, expect, it, vi } from 'vitest';
import { sendInteractiveList } from './meta-api';

afterEach(() => vi.unstubAllGlobals());
describe('list section titles sent to Meta', () => {
  const args = { phoneNumberId: 'phone', accessToken: 'test', to: '123456789', bodyText: 'Choose', buttonLabel: 'Options' };
  async function payload(sections: Parameters<typeof sendInteractiveList>[0]['sections']) {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ messages: [{ id: 'wamid.test' }] }));
    vi.stubGlobal('fetch', fetcher);
    await sendInteractiveList({ ...args, sections });
    return JSON.parse(fetcher.mock.calls[0][1].body).interactive.action.sections;
  }
  it('fills every missing title when there are multiple sections without changing row ids', async () => {
    const result = await payload([
      { title: '', rows: [{ id: 'payment', title: 'Payments' }] },
      { title: '   ', rows: [{ id: 'jobs', title: 'Jobs' }] },
    ]);
    expect(result[0].title).toMatch(/1$/);
    expect(result[1].title).toMatch(/2$/);
    expect(result.map((section: { rows: { id: string }[] }) => section.rows[0].id)).toEqual(['payment', 'jobs']);
  });
  it('keeps configured titles and leaves a single untitled section optional', async () => {
    expect((await payload([{ title: '', rows: [{ id: 'one', title: 'One' }] }]))[0]).not.toHaveProperty('title');
    expect((await payload([
      { title: ' Support ', rows: [{ id: 'one', title: 'One' }] },
      { title: 'Careers', rows: [{ id: 'two', title: 'Two' }] },
    ])).map((section: { title: string }) => section.title)).toEqual(['Support', 'Careers']);
  });
});
