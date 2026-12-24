type Connection = { saveData?: boolean };
/** The device was asked to spare its data line: nothing is fetched before it is asked for. */
export const sparesData = () => typeof navigator !== "undefined" && (navigator as { connection?: Connection }).connection?.saveData === true;

/**
 * Fetches a screen's file when a hand is on its way to it, once however often
 * it passes by. One that failed may be tried again.
 */
export function fetchAhead(file: () => Promise<unknown>, spares = sparesData): () => void {
  let asked = false;
  return () => {
    if (asked || spares()) return;
    asked = true;
    file().catch(() => { asked = false; });
  };
}
