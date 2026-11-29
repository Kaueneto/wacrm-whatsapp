import { describe, expect, it } from 'vitest';
import { collectionDoneId, DEFAULT_INACTIVITY, isCollectionDone, validInactivity } from './collection';
import { deriveCanvasEdges, outgoingSlots, unlinkNodeReferences } from './edges';
import { validateFlowForActivation } from './validate';
import type { BuilderNode } from '@/components/flows/shared';
describe('multiple-message collection configuration', () => {
  it('requires an explicit conclusion and rejects old completion buttons', () => {
    expect(isCollectionDone({ kind: 'text', text: 'Meu nome é Ana, ainda não terminei' }, 'new', 'concluir')).toBe(false);
    expect(isCollectionDone({ kind: 'text', text: ' CONCLUIR ' }, 'new', 'concluir')).toBe(true);
    expect(isCollectionDone({ kind: 'interactive_reply', reply_id: collectionDoneId('old') }, 'new', 'concluir')).toBe(false);
    expect(isCollectionDone({ kind: 'interactive_reply', reply_id: collectionDoneId('new') }, 'new', 'concluir')).toBe(true);
  });
  it('validates and connects the new node in the graph', () => {
    const nodes: BuilderNode[] = [{ node_key: 'collect', node_type: 'collect_messages', config: { prompt_text: 'Envie seus dados', var_key: 'dados', done_label: 'Concluir', done_keyword: 'concluir', next_node_key: 'end', inactivity: DEFAULT_INACTIVITY } }, { node_key: 'end', node_type: 'end', config: {} }];
    expect(validateFlowForActivation({ name: 'Dados', entry_node_id: 'collect', trigger_type: 'manual', trigger_config: {} }, nodes)).toEqual([]);
    expect(deriveCanvasEdges(nodes)[0].target).toBe('end');
    expect(outgoingSlots(nodes[0])).toHaveLength(1);
    expect(unlinkNodeReferences(nodes, 'end')[0].config.next_node_key).toBe('');
  });
  it.each([{ reminder_minutes: 0 }, { close_minutes: 2 }, { close_minutes: 1381 }, { close_minutes: NaN }, { reminder_text: '' }])('rejects unsafe inactivity settings %j', (patch) => {
    expect(validInactivity({ ...DEFAULT_INACTIVITY, ...patch })).toBe(false);
  });
  it('keeps inactivity opt-in for existing flows', () => {
    expect(validInactivity(undefined)).toBe(true); expect(validInactivity({ enabled: false })).toBe(true);
  });
});
