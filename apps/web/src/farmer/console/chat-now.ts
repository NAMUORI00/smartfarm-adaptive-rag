import { useEffect, useState } from "react";
import { getDashboardSnapshot } from "../../api";
import type { DashboardSnapshot, FarmId } from "../../types";

type Snapshot = Pick<DashboardSnapshot, "metrics" | "alerts" | "actuators">;
/** The farm as it reads now. `snapshot` is null until the first reply; `connected` is false while replies fail. */
export type LiveFarm = { snapshot: Snapshot | null; connected: boolean };

const EVERY = 10_000;

/**
 * The farm's present readings for the advisor. The workspace hands them over;
 * where it does not, the advisor reads them itself while it is open.
 */
export function useFarmNow(farmId: FarmId, open: boolean, given: LiveFarm | null): LiveFarm {
  const [own, setOwn] = useState<LiveFarm>({ snapshot: null, connected: true });
  const mustRead = open && !given;
  useEffect(() => {
    if (!mustRead) return;
    let live = true;
    const read = () => getDashboardSnapshot(farmId)
      .then((r) => { if (live) setOwn((now) => (r.data ? { snapshot: r.data, connected: !r.error } : { ...now, connected: false })); })
      .catch(() => { if (live) setOwn((now) => ({ ...now, connected: false })); });
    void read();
    const timer = window.setInterval(() => void read(), EVERY);
    return () => { live = false; window.clearInterval(timer); };
  }, [mustRead, farmId]);
  return given ?? own;
}
