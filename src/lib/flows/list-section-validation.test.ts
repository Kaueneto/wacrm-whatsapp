import { describe, expect, it } from 'vitest';
import { validateFlowForActivation, validateListSectionTitles } from './validate';

describe('required list section titles', () => {
  const node = (titles: string[]) => ({ node_key: 'list', node_type: 'send_list', config: {
    text: 'Choose', button_label: 'Options', sections: titles.map((title, i) => ({ title, rows: [{ reply_id: `row_${i}`, title: 'Choice', next_node_key: 'end' }] })),
  } });
  it('keeps a single section title optional and requires every title for multiple sections', () => {
    expect(validateListSectionTitles(node(['']))).toEqual([]);
    expect(validateListSectionTitles(node(['', '   ']))).toHaveLength(2);
    expect(validateListSectionTitles(node(['Support', 'Careers']))).toEqual([]);
  });
  it('rejects section titles beyond the 24 character limit', () => {
    expect(validateListSectionTitles(node(['x'.repeat(25)]))[0].field).toBe('sections.0.title');
  });
  it('blocks activation on an otherwise valid graph with untitled sections', () => {
    const issues = validateFlowForActivation({ name: 'Test', trigger_type: 'manual', trigger_config: {}, entry_node_id: 'list' }, [node(['', 'Careers']), { node_key: 'end', node_type: 'end', config: {} }]);
    expect(issues).toEqual(expect.arrayContaining([expect.objectContaining({ severity: 'error', field: 'sections.0.title' })]));
  });
});
