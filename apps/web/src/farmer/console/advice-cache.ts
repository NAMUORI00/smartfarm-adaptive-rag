/** When an analysis is asked for: how long an answer is kept, and what becomes of a question that failed. */
export type Kept = { at: number; status: "loading" | "ready" | "error"; /** Questions in a row that failed. */ failed: number };

const TTL = 5 * 60_000, PAUSE = 60_000, TRIES = 2;

/** Whether to ask when the list of alerts is gone through. */
export function adviceDue(kept: Kept | undefined, now: number): boolean {
  if (!kept) return true;
  return kept.status !== "loading" && now - kept.at >= (kept.status === "error" ? PAUSE : TTL);
}

/**
 * How long until a failed question is put again by itself; null when it is not.
 * Once is enough for a line that dropped for a moment. A server that is down
 * would only be asked for ever: after that it is the reader's button.
 */
export const askAgainIn = (kept: Kept | undefined, now: number): number | null => (kept?.status === "error" && kept.failed < TRIES ? Math.max(0, kept.at + PAUSE - now) : null);

/** What to say when another analysis was asked for and nothing new stands there. Empty when it did change. */
export function sameAdvice(before: { generatedAt: string | null; warning: string } | null, now: { generatedAt: string | null; warning: string }): "none" | "same" | "" {
  return !before || before.warning !== now.warning ? "" : before.generatedAt === now.generatedAt ? "none" : "same";
}
