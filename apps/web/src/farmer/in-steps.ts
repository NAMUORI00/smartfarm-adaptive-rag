import { startTransition, useEffect, useState } from "react";

/**
 * Counts up to `steps`, one after each drawing: what a screen shows first is
 * drawn at once and the rest behind it in pieces, so that a press in between
 * is answered. `whole` starts at the end, `go` holds the count while the
 * screen has nothing to show yet.
 */
export function useInSteps(steps: number, { whole = false, go = true }: { whole?: boolean; go?: boolean } = {}): number {
  const [at, setAt] = useState(whole ? steps : 0);
  useEffect(() => {
    if (!go || at >= steps) return;
    const id = window.setTimeout(() => startTransition(() => setAt(at + 1)));
    return () => window.clearTimeout(id);
  }, [at, go, steps]);
  return at;
}
