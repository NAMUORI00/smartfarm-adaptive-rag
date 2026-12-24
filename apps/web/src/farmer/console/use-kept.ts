import { useEffect, useState } from "react";
import { kept } from "../storage";

const TRY = "farmer.tryKeep";
/** Whether what the console holds under a key will still be here after the page closes. Asked by writing, so nobody is promised it before the first word. */
function keptHere(key: string): boolean {
  try {
    localStorage.setItem(TRY, "1");
    localStorage.removeItem(TRY);
    return localStorage.getItem(key) === kept.get(key);
  } catch { return false; }
}

/**
 * One value kept on this device. Another window of the console that changes it
 * changes it here too, and `latest` reads what stands there now, for a change
 * that must not write over somebody else's.
 */
export function useKept(key: string): { raw: string | null; /** False when it lives only until the page closes. */ saved: boolean; latest: () => string | null; set: (raw: string) => boolean } {
  const read = () => ({ key, raw: kept.get(key), saved: keptHere(key) });
  const [held, setHeld] = useState(read);
  const now = held.key === key ? held : read();
  if (now !== held) setHeld(now);
  useEffect(() => {
    // A cleared storage names no key.
    const told = (e: StorageEvent) => { if (e.key === key || e.key === null) setHeld({ key, raw: kept.get(key), saved: keptHere(key) }); };
    window.addEventListener("storage", told);
    return () => window.removeEventListener("storage", told);
  }, [key]);
  return {
    raw: now.raw, saved: now.saved, latest: () => kept.get(key),
    set: (raw) => { const saved = kept.set(key, raw); setHeld({ key, raw, saved }); return saved; },
  };
}
