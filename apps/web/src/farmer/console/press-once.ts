import type { KeyboardEvent } from "react";

/** Presses that follow one another faster than this are one press: a double click, a hand that did not see the first one land. */
const ONE_PRESS_MS = 600;

/** Lets the first press of a run through. `what` names what is pressed for; another thing is another press. */
export function onePress(now: () => number = () => performance.now()): (what: string) => boolean {
  let last = -Infinity, of = "";
  return (what) => {
    const at = now(), first = what !== of || at - last > ONE_PRESS_MS;
    last = at; of = what;
    return first;
  };
}

/** For a form's onKeyDown: Enter held down sends once. In a text of several lines it goes on making lines. */
export const holdsEnter = (e: Pick<KeyboardEvent, "key" | "repeat"> & { target: unknown }): boolean =>
  e.repeat && e.key === "Enter" && (e.target as { tagName?: string } | null)?.tagName !== "TEXTAREA";
