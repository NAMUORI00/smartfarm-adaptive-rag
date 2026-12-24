import { useEffect, useMemo, useState } from "react";
import { kept } from "../storage";
import { booksKey, readBooks } from "./farm-money";
import type { Books } from "./farm-money";
import { BOOKS_EVENT } from "./order-watch";

/** The farm's books on this device. Another window of it may have written meanwhile, so every change starts from what is kept now. */
export function useBooks(farmId: string) {
  const key = booksKey(farmId);
  const [held, setHeld] = useState(() => ({ key, text: kept.get(key) }));
  /** False once the browser refused to keep a change: it is gone when the page closes. */
  const [safe, setSafe] = useState(true);
  const text = held.key === key ? held.text : kept.get(key), books = useMemo(() => readBooks(text), [text]);
  useEffect(() => {
    const on = (e: StorageEvent) => { if (e.key === key || e.key === null) setHeld({ key, text: kept.get(key) }); };
    window.addEventListener("storage", on);
    return () => window.removeEventListener("storage", on);
  }, [key]);
  const change = (make: (now: Books) => Books) => {
    const next = JSON.stringify(make(readBooks(kept.get(key))));
    setSafe(kept.set(key, next));
    setHeld({ key, text: next });
    window.dispatchEvent(new Event(BOOKS_EVENT));
  };
  return { books, change, safe };
}
