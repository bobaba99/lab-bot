/**
 * Concurrent attachment-download helper shared by the chat adapters.
 *
 * A message can carry several attachments; downloading them sequentially lets
 * one slow CDN host delay every later file (and, with the per-download
 * timeout, stack worst cases to N × timeout). Promise.allSettled runs them in
 * parallel while keeping the adapters' per-file semantics: a download that
 * throws is reported via `onError` and skipped, one that resolves `undefined`
 * (policy refusal) is skipped silently, and results keep the input order.
 *
 * `onError` must not throw — a throw would reject the whole batch.
 */
export async function downloadAll<Item, Result>(
  items: Item[],
  download: (item: Item) => Promise<Result | undefined>,
  onError: (item: Item, reason: unknown) => void,
): Promise<Result[]> {
  const settled = await Promise.allSettled(items.map((item) => download(item)));
  return settled.flatMap((result, i) => {
    if (result.status === "rejected") {
      onError(items[i]!, result.reason);
      return [];
    }
    return result.value === undefined ? [] : [result.value];
  });
}
