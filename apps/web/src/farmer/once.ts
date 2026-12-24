/**
 * One fetch of a file, however many ask for it: the build's own loader waits
 * for a file's styles only the first time it is called. One that failed may be
 * tried again.
 */
export function once<V>(file: () => Promise<V>): () => Promise<V> {
  let coming: Promise<V> | null = null;
  return () => (coming ??= file().catch((error: unknown) => { coming = null; throw error; }));
}
