import { useEffect, useRef } from "react";
import type { KeyboardEvent } from "react";

/** Nobody has read a question that has stood for less than this. */
const UNREAD_MS = 600;

/**
 * The button that answers a question often comes up where the one that asked it
 * was: the second half of a double press, or a key held down, would answer
 * unread. Such a press does nothing here. `question` changes when a new one is
 * put.
 */
export function useAnswer(question: unknown, onAnswer: () => void) {
  const since = useRef(0);
  useEffect(() => { since.current = performance.now(); }, [question]);
  return {
    onClick: () => { if (performance.now() - since.current > UNREAD_MS) onAnswer(); },
    onKeyDown: (e: KeyboardEvent) => { if (e.repeat && e.key === "Enter") e.preventDefault(); },
  };
}
