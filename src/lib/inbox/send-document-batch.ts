/** Keep order and stop at the first failure so retrying only sends remaining files. */
export async function sendDocumentBatch<T>(
  items: readonly T[],
  send: (item: T) => Promise<boolean>,
  onSent: (item: T) => void,
  isActive: () => boolean = () => true
) {
  for (const item of items) {
    if (!isActive()) break;
    if (!(await send(item))) break;
    onSent(item);
  }
}
