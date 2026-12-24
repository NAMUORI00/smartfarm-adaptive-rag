/**
 * A recorded farm is being replayed (src/demo/replay.ts). Its records carry
 * the time of now and the texts inside them the time they were written, and
 * what the recording does not hold is missing from it, not lost.
 */
export const replaying = (): boolean => !!(globalThis as { __smartfarmReplay?: { capturedAt?: string } }).__smartfarmReplay?.capturedAt;
