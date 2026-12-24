/**
 * What the console keeps on this device. A browser may refuse to keep anything
 * (a private window, a full disk, a policy): the value then lives until the
 * page closes, and no screen stops because of it.
 */
type Area = "localStorage" | "sessionStorage";

function keeper(area: Area) {
  const held = new Map<string, string>();
  const store = (): Storage | null => { try { return globalThis[area] ?? null; } catch { return null; } };
  return {
    get(key: string): string | null {
      const value = held.get(key);
      if (value !== undefined) return value;
      try { return store()?.getItem(key) ?? null; } catch { return null; }
    },
    /** True when the value will still be here after the page closes. */
    set(key: string, value: string): boolean {
      try {
        const s = store();
        if (s) { s.setItem(key, value); held.delete(key); return true; }
      } catch { /* refused or full: held below */ }
      held.set(key, value);
      return false;
    },
    remove(key: string): void {
      held.delete(key);
      try { store()?.removeItem(key); } catch { /* nothing was kept */ }
    },
    keys(): string[] {
      let kept: string[] = [];
      try { kept = Object.keys(store() ?? {}); } catch { /* only what is held */ }
      return [...new Set([...kept, ...held.keys()])];
    },
  };
}

/** An object of named parts, which is what most kept values are. */
export const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
/** A kept text read back. Null when it is not JSON or not of the shape the screen can use: another version, or another program, may have left it. */
export function readBack<T>(text: string | null, fits: (value: unknown) => value is T): T | null {
  try {
    const value: unknown = JSON.parse(text ?? "null");
    return fits(value) ? value : null;
  } catch { return null; }
}
/** A kept list of ids. */
export const readIds = (text: string | null): string[] => (readBack(text, Array.isArray) ?? []).filter((x): x is string => typeof x === "string");

/** Kept until it is removed. */
export const kept = keeper("localStorage");
/** Set once the tour has been walked or left on this device. */
export const TOUR_KEY = "farmer.tutorialDone";
/** Kept until the tab closes. */
export const visit = keeper("sessionStorage");
