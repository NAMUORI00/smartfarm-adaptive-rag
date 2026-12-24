/**
 * Reads of one list are shared while one of them is on its way. A change ends
 * that: a read that left before it knows nothing of it, so whoever reads
 * after the change gets a read of its own.
 */
export function sharedReads() {
  const pending = new Map<string, Promise<unknown>>()
  return {
    read<T>(key: string, ask: () => Promise<T>): Promise<T> {
      const existing = pending.get(key)
      if (existing) return existing as Promise<T>
      const work = ask().finally(() => { if (pending.get(key) === work) pending.delete(key) })
      pending.set(key, work)
      return work
    },
    write<T>(send: () => Promise<T>): Promise<T> {
      return send().finally(() => pending.clear())
    },
  }
}

/**
 * Of several reads of one thing, only the one that left last is shown: a late
 * answer must not put back what the screen has already moved on from.
 */
export function lastRead() {
  const left = new Map<string, number>()
  return (key: string): (() => boolean) => {
    const turn = (left.get(key) ?? 0) + 1
    left.set(key, turn)
    return () => left.get(key) === turn
  }
}

/**
 * Whether a sensor sent a value at all. One that did not is left out, as a
 * sensor that has not reported: kept as an empty text it would count as zero
 * further on, and zero is a reading.
 */
export const hasReading = (value: unknown): boolean =>
  typeof value === 'boolean' || ((typeof value === 'number' || typeof value === 'string') && String(value).trim() !== '' && Number.isFinite(Number(value)))

/** A value as it came, or null: what a machine that reported nothing has. */
export const readingOr = <T>(value: T | null | undefined): T | null => (value != null && hasReading(value) ? value : null)
