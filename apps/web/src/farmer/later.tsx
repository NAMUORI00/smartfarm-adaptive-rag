import { createContext, lazy, Suspense, useContext, useEffect, useState } from "react";
import type { ComponentProps, ComponentType, ReactNode } from "react";
import { once } from "./once";

const Wait = createContext<ReactNode>(undefined);

/**
 * A screen with a file of its own, fetched when it is first shown. React keeps
 * what stands in for such a part up for 300 ms however soon the file is here;
 * inside `Coming` this one goes in as soon as it has arrived, and at once when
 * it was fetched before.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function later<C extends ComponentType<any>>(file: () => Promise<{ default: C }>): C & { load: () => Promise<unknown> } {
  type P = ComponentProps<C> & object;
  let here: ComponentType<P> | null = null;
  const load = once(() => file().then((m) => ({ default: (here = m.default as unknown as ComponentType<P>) })));
  // Outside `Coming` it holds back the change that shows it: what was on the screen stays until it is here.
  const Held = lazy(load) as unknown as ComponentType<P>;
  function Later(props: P) {
    const wait = useContext(Wait);
    // What it began as it stays, or it would lose what was done in it.
    const [Part, setPart] = useState<ComponentType<P> | null>(() => here ?? (wait === undefined ? Held : null));
    const [fault, setFault] = useState<{ error: unknown } | null>(null);
    useEffect(() => {
      if (Part) return;
      let gone = false;
      load().then((m) => { if (!gone) setPart(() => m.default); }, (error: unknown) => { if (!gone) setFault({ error }); });
      return () => { gone = true; };
    }, [Part]);
    if (fault) throw fault.error;
    // What is inside waits in its own way.
    return Part ? <Wait.Provider value={undefined}><Part {...props} /></Wait.Provider> : wait;
  }
  return Object.assign(Later, { load }) as unknown as C & { load: () => Promise<unknown> };
}

/** Where such a part goes, and what stands there until it has come. `hold`: what is on the screen now does, for a change made in a transition. */
export function Coming({ fallback, hold = false, children }: { fallback: ReactNode; hold?: boolean; children: ReactNode }) {
  return <Wait.Provider value={hold ? undefined : fallback ?? null}><Suspense fallback={fallback}>{children}</Suspense></Wait.Provider>;
}
