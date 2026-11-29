import { describe, expect, it } from 'vitest';
import { validateFlowForActivation } from './validate';
import {
  applyEdgeConnection,
  deriveCanvasEdges,
  outgoingSlots,
  unlinkNodeReferences,
} from './edges';
import { attachmentStoragePath } from './email-delivery';
import type { BuilderNode } from '@/components/flows/shared';

const nodes: BuilderNode[] = [
  {
    node_key: 'pdf',
    node_type: 'collect_file',
    config: {
      prompt_text: 'Envie o PDF',
      var_key: 'curriculo',
      next_node_key: 'email',
    },
  },
  {
    node_key: 'email',
    node_type: 'send_email',
    config: {
      to: 'rh@example.com',
      subject: 'Currículo',
      text: 'Área: {{vars.area}}',
      attachment_var: 'curriculo',
      next_node_key: 'ok',
      failure_next: 'rh',
    },
  },
  { node_key: 'ok', node_type: 'end', config: {} },
  { node_key: 'rh', node_type: 'handoff', config: {} },
];
const flow = {
  name: 'RH',
  entry_node_id: 'pdf',
  trigger_type: 'manual' as const,
  trigger_config: {},
};

describe('PDF and email flow graph', () => {
  it('validates the complete PDF → email → success/failure journey', () =>
    expect(validateFlowForActivation(flow, nodes)).toEqual([]));
  it('requires a separate failure route rather than acknowledging an unconfirmed email', () => {
    const changed = nodes.map((node) =>
      node.node_key === 'email'
        ? { ...node, config: { ...node.config, failure_next: 'ok' } }
        : node
    );
    expect(validateFlowForActivation(flow, changed)).toContainEqual(
      expect.objectContaining({ field: 'failure_next', severity: 'error' })
    );
  });
  it('renders, connects and unlinks both email exits', () => {
    expect(
      deriveCanvasEdges(nodes)
        .filter((edge) => edge.source === 'email')
        .map((edge) => edge.target)
    ).toEqual(['ok', 'rh']);
    expect(outgoingSlots(nodes[1]).map((slot) => slot.id)).toEqual([
      'next',
      'failure',
    ]);
    expect(applyEdgeConnection(nodes[1], 'failure', 'other')).toEqual({
      failure_next: 'other',
    });
    expect(unlinkNodeReferences(nodes, 'rh')[1].config.failure_next).toBe('');
  });
  it('only accepts attachment paths from this project and account', () => {
    const root = 'https://project.supabase.co';
    expect(
      attachmentStoragePath(
        `${root}/storage/v1/object/public/chat-media/account-a/inbound/file.pdf`,
        'a',
        root
      )
    ).toBe('account-a/inbound/file.pdf');
    for (const url of [
      `${root}/storage/v1/object/public/chat-media/account-b/file.pdf`,
      'https://evil.test/file.pdf',
      `${root}/storage/v1/object/public/other/account-a/file.pdf`,
    ])
      expect(() => attachmentStoragePath(url, 'a', root)).toThrow();
  });
});
