import { describe, expect, it } from 'vitest';
import { sendDocumentBatch } from './send-document-batch';

describe('sending multiple documents', () => {
  it('preserves document order and each individual caption', async () => {
    const files = [
      { id: 1, caption: 'First caption' },
      { id: 2, caption: 'Second caption' },
    ];
    const sent: typeof files = [];
    const removed: number[] = [];
    await sendDocumentBatch(
      files,
      async (item) => {
        sent.push(item);
        return true;
      },
      (item) => {
        removed.push(item.id);
      }
    );
    expect(sent).toEqual(files);
    expect(removed).toEqual([1, 2]);
  });
  it('keeps the failed document and all remaining files available for retry', async () => {
    let remaining = [1, 2, 3];
    const attempted: number[] = [];
    await sendDocumentBatch(
      remaining,
      async (item) => {
        attempted.push(item);
        return item !== 2;
      },
      (item) => {
        remaining = remaining.filter((value) => value !== item);
      }
    );
    expect(attempted).toEqual([1, 2]);
    expect(remaining).toEqual([2, 3]);
  });
  it('does not start further sends after navigating away', async () => {
    let active = true;
    const sent: number[] = [];
    await sendDocumentBatch(
      [1, 2],
      async (item) => {
        sent.push(item);
        active = false;
        return true;
      },
      () => {},
      () => active
    );
    expect(sent).toEqual([1]);
  });
});
