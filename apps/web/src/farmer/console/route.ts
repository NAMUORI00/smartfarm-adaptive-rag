/**
 * The console's address. Every screen can be linked to and the browser's back
 * button walks through them: "#dashboard" is the overview, and what follows it
 * names a view ("#dashboard/climate"), a place ("#dashboard/bed/bed-02/1"), or
 * a view with its settings ("#dashboard/log?k=control"). Plain "#dashboard",
 * the address shared before, keeps opening the overview.
 */
export const VIEWS = ["climate", "equipment", "crops", "camera", "log", "library", "business", "settings", "report", "research", "wall"] as const;
export type ConsoleView = "map" | (typeof VIEWS)[number];

export type ConsolePlace =
  | { kind: "zone"; zoneId: string }
  | { kind: "bed"; bedId: string; tier: number }
  | { kind: "device"; key: string };

export type ConsoleRoute = { view: ConsoleView; place: ConsolePlace | null; params: Record<string, string> };

export const ROOT = "#dashboard";

/** True for "#dashboard" and anything under it: the address asks for the console, not the first page. */
export function isConsoleHash(hash: string): boolean {
  return hash === ROOT || hash.startsWith(`${ROOT}/`) || hash.startsWith(`${ROOT}?`);
}

/** True when the address names a screen the console does not have. parseRoute answers it with the overview. */
export function isLostHash(hash: string): boolean {
  if (!isConsoleHash(hash)) return false;
  const [head] = hash.slice(ROOT.length).split("?")[0].split("/").filter(Boolean).map(decode);
  return head !== undefined && !["zone", "bed", "device", ...VIEWS].includes(head);
}

export function parseRoute(hash: string): ConsoleRoute | null {
  if (!isConsoleHash(hash)) return null;
  const rest = hash.slice(ROOT.length);
  const [path, query = ""] = rest.split("?");
  const parts = path.split("/").filter(Boolean).map(decode);
  const params: Record<string, string> = {};
  for (const pair of query.split("&").filter(Boolean)) {
    const at = pair.indexOf("=");
    params[decode(at < 0 ? pair : pair.slice(0, at))] = at < 0 ? "" : decode(pair.slice(at + 1));
  }
  const [head, a, b] = parts;
  if (head === "zone" && a) return { view: "map", place: { kind: "zone", zoneId: a }, params };
  if (head === "bed" && a) {
    const tier = Number(b);
    return { view: "map", place: { kind: "bed", bedId: a, tier: Number.isInteger(tier) && tier > 0 ? tier : 1 }, params };
  }
  if (head === "device" && a) return { view: "map", place: { kind: "device", key: a }, params };
  const view = (VIEWS as readonly string[]).includes(head ?? "") ? (head as ConsoleView) : "map";
  // The equipment view keeps the device whose controls are open beside the diagram.
  const place = view === "equipment" && a ? { kind: "device" as const, key: a } : null;
  // Settings belong to the screen the address names: one that does not exist leaves none behind.
  return { view, place, params: isLostHash(hash) ? {} : params };
}

export function formatRoute(route: { view: ConsoleView; place?: ConsolePlace | null; params?: Record<string, string | null | undefined> }): string {
  const { view, place } = route;
  const path = view === "map"
    ? !place ? ""
      : place.kind === "zone" ? `/zone/${encode(place.zoneId)}`
      : place.kind === "bed" ? `/bed/${encode(place.bedId)}/${place.tier}`
      : `/device/${encode(place.key)}`
    : `/${view}${view === "equipment" && place?.kind === "device" ? `/${encode(place.key)}` : ""}`;
  const query = Object.entries(route.params ?? {})
    .filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== "")
    .map(([key, value]) => `${encode(key)}=${encode(value)}`)
    .join("&");
  return `${ROOT}${path}${query ? `?${query}` : ""}`;
}

/** Where a report goes back to: the settings, or the log it was opened from. Its address then carries the log's own settings, so the list comes back as it was left. */
export function reportBack({ from, ...rest }: Record<string, string>): { view: "log" | "settings"; params: Record<string, string> } {
  return from === "log" ? { view: "log", params: rest } : { view: "settings", params: {} };
}

/** Colons and commas stay readable in an address ("device/zone-a:heater"). Half an emoji, which no address can hold, is left out. */
function encode(value: string): string {
  return encodeURIComponent(value.replace(/\p{Surrogate}/gu, "")).replace(/%3A/gi, ":").replace(/%2C/gi, ",");
}
function decode(value: string): string {
  try { return decodeURIComponent(value.replace(/\+/g, " ")); } catch { return value; }
}
