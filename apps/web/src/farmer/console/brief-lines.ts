import type { Actuator, CultivationStrategyThreshold } from "../../types";
import type { BriefItem, BriefSource, BriefTone } from "../ai-brief";
import type { CropCycle } from "../../farm-spatial";
import type { WeatherForecast } from "../assist-api";
import { getLang, L, place } from "../i18n.ts";
import { deviceLevel, deviceShortLabel } from "../stage-cues.ts";
import { shortStamp } from "../time-format.ts";
import { stoodText } from "./day-count.ts";
import { byHarvest, harvestState } from "./harvest.ts";
import { stateWord } from "./log-words.ts";

/**
 * The words of the briefing column: how long a thing has lasted, how pressing
 * it is, where it is, and which day of the forecast leaves the farm's range.
 * Everything here is worked out from records; nothing is estimated.
 */

/** How long it has lasted: "11일째" by the farm's calendar, "5시간째" within the first day. Null when the start is unknown. */
export function lasted(since: string | null | undefined, now = Date.now()): string | null {
  const at = since ? Date.parse(since) : NaN;
  if (!Number.isFinite(at)) return null;
  return stoodText(at, now);
}

/**
 * With nothing to look at, what comes next: how many harvests are registered
 * and which of them is the nearest. Null when none lies ahead.
 */
export function nextHarvest(cycles: readonly CropCycle[], bedName: (bedId: string) => string, now = Date.now()): { bedId: string; tier: number; text: string } | null {
  const ahead = cycles.filter((c) => c.status === "growing").map((c) => ({ c, s: harvestState(c, now) })).filter((x) => x.s.phase === "before").sort((a, b) => byHarvest(a.s, b.s));
  const first = ahead[0];
  if (!first) return null;
  const { bed_id: bedId, tier } = first.c, days = first.s.days, name = bedName(bedId);
  return { bedId, tier, text: L(
    `수확 예정 ${ahead.length}건 가운데 ${name} ${tier}단이 ${days}일 뒤로 가장 가깝습니다.`,
    `${ahead.length} ${ahead.length === 1 ? "harvest is" : "harvests are"} planned. ${name}, tier ${tier} is the nearest, in ${days} ${days === 1 ? "day" : "days"}.`,
  ) };
}

/** "12.11 01:17부터, 11일째" */
export function sinceLine(since: string | null | undefined, now = Date.now()): string | null {
  const how = lasted(since, now);
  if (!how) return null;
  const at = shortStamp(since, new Date(now));
  return L(`${at}부터, ${how}`, `since ${at}, ${how}`);
}

export const urgencyWord = (tone: BriefTone): string =>
  tone === "danger" ? L("긴급", "Urgent") : tone === "attention" ? L("주의", "Caution") : L("참고", "Note");

/** What an item rests on, as words of one line. That a camera is an example stands in the tag beside the name. */
export const sourceWord = (source: BriefSource): string => ({
  sensor: L("센서 교차 확인", "sensors cross-checked"),
  device: L("설비 보고", "equipment report"),
  camera: L("카메라 AI 판독", "AI reading of the camera"),
  records: L("재배 기록", "crop records"),
  advice: L("다시 확인한 AI 답변", "rechecked AI answer"),
  guides: L("재배 자료 조건", "guide conditions"),
  weather: L("기상 예보", "weather forecast"),
  orders: L("납품 예정과 예상 수확량", "promised deliveries and the expected harvest"),
}[source]);

/**
 * The order a person should take them in. An alert somebody has marked as seen
 * is still open: an urgent one stays above everything that is not urgent,
 * behind the urgent ones nobody has looked at yet. What is only good to know
 * comes after what needs a look. The rest keep the order the rules gave them.
 * Ordering an ordered list changes nothing.
 */
export function briefOrder(items: readonly BriefItem[]): BriefItem[] {
  const step = (i: BriefItem) => (i.id === "reconnect" ? 0 : i.tone === "danger" ? (i.acknowledgedAt ? 2 : 1) : i.tone === "attention" ? 3 : 4);
  return items.map((item, at) => ({ item, at })).sort((a, b) => step(a.item) - step(b.item) || a.at - b.at).map((x) => x.item);
}

type ZoneLabel = (id: string) => string;
const zoneOf = (item: Pick<BriefItem, "anchor">, zoneLabel: ZoneLabel): string => (item.anchor ? place(zoneLabel(item.anchor.zoneId)) : "");

/** The conclusion with the zone in front, when it would not say where by itself. A bed's name is already a place. */
export function placedWhat(item: Pick<BriefItem, "what" | "anchor">, zoneLabel: ZoneLabel): string {
  const zone = zoneOf(item, zoneLabel);
  if (!zone || !item.anchor || item.anchor.kind === "bed" || (item.anchor.kind === "camera" && item.anchor.bedId) || item.what.includes(zone)) return item.what;
  // A camera's own name already ends in a colon in English: "Zone B, Entrance: Person entering".
  return L(`${zone} ${item.what}`, `${zone}${item.what.includes(": ") ? "," : ":"} ${item.what}`);
}

/** The words that are left when the place in front has been said already. */
export function withoutPlace(what: string, where: string): string {
  if (!where || !what.startsWith(where)) return what;
  const rest = what.slice(where.length).replace(/^[\s:,]+/, "");
  return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : what;
}

/** The same conclusion under a heading that already names the zone. */
export const unplacedWhat = (item: Pick<BriefItem, "what" | "anchor">, zoneLabel: ZoneLabel): string => withoutPlace(item.what, zoneOf(item, zoneLabel));

/** The reasoning in two parts: what the open card says, one or two lines, and what waits behind "더 보기". */
export function reasonParts(why: string): { lead: string; rest: string } {
  const sentences = why.trim().split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length < 2) return { lead: why.trim(), rest: "" };
  // Two short sentences are two or three lines of the column.
  const room = getLang() === "en" ? 120 : 68;
  const take = `${sentences[0]} ${sentences[1]}`.length <= room ? 2 : 1;
  return { lead: sentences.slice(0, take).join(" "), rest: sentences.slice(take).join(" ") };
}

export type AnalysisPart = { title: string; lines: string[] };

const CARD_END: Record<string, string> = { 가: "이", 를: "을", 는: "은", 와: "과", 로: "으로" };
const plainText = (line: string) => line
  .replace(/^(?:\d+[.)]|[-*•])\s+/, "")
  .replace(/\*\*([^*]+)\*\*/g, "$1")
  .replace(/\s*·\s*/g, ", ")
  .replace(/\s*—\s*/g, ", ")
  // The analysis calls the console's own proposal a card, and a doubtful sensor its health.
  .replace(/조정\s?카드([가를는와로]?)/g, (_, end: string) => `조정안${CARD_END[end] ?? ""}`)
  .replace(/센서\s*건전성/g, "센서 상태")
  .trim();

/** The headings an analysis uses. The framed ones are written around it by the server: the alert said again, and the rule every alert carries. */
const PART_TITLES: { find: RegExp; ko: string; en: string; frame?: true }[] = [
  { find: /현재\s*상황|current/i, ko: "현재 상황", en: "Now", frame: true },
  { find: /우선\s*점검|priority|check.*first/i, ko: "우선 점검", en: "Check first" },
  { find: /조정\s*제안|adjust/i, ko: "조정 제안", en: "Suggested adjustment" },
  { find: /확인\s*필요|confirm/i, ko: "확인 필요", en: "To confirm" },
  { find: /운영\s*원칙|principle/i, ko: "운영 원칙", en: "Working rule", frame: true },
];
/** The server's pointer to the proposal, which stands as a button beside the item. */
const POINTER = /조정안을 아래에 준비했습니다/;

/**
 * What the AI's analysis adds to the item it stands under, as short headed
 * lists instead of one block of marked-up text. What the server wrote around
 * it is left out, because the item has said it already; when there is nothing
 * else, it is shown as it came.
 */
export function analysisParts(markdown: string): AnalysisPart[] {
  const parts: (AnalysisPart & { frame: boolean })[] = [];
  for (const raw of markdown.split("\n")) {
    const line = raw.trim();
    const head = /^(?:\*\*([^*]+)\*\*|#{1,4}\s+(.+?))\s*:?$/.exec(line);
    if (head) {
      const name = plainText(head[1] ?? head[2]).replace(/:$/, "");
      const known = PART_TITLES.find((t) => t.find.test(name));
      parts.push({ title: known ? L(known.ko, known.en) : name, lines: [], frame: !!known?.frame });
      continue;
    }
    const text = plainText(line);
    if (!text || POINTER.test(text)) continue;
    if (!parts.length) parts.push({ title: "", lines: [], frame: false });
    parts[parts.length - 1].lines.push(text);
  }
  const said = parts.filter((p) => p.lines.length > 0), own = said.filter((p) => !p.frame);
  return (own.length ? own : said).map(({ title, lines }) => ({ title, lines }));
}

/** What a machine reports, in the console's own words: "가동", "정지", "12% 열림", "92% 펼침". */
export function deviceStateText(d: Pick<Actuator, "target" | "state" | "effectiveValue" | "reportedValue" | "capability" | "health">): string {
  const level = deviceLevel(d);
  return level.text === L("보고 없음", "No report") ? level.text : stateWord(d.target, level.percent ?? level.on);
}

/* ------------------------------------------------------------ forecast */

/** Rain worth a look at the vents and the drains: the amount the briefing's own rule uses. */
export const HEAVY_RAIN_MM = 30;

export type ForecastCell = { text: string; /** Said only where the day leaves the farm's own range. */ mark: string | null };
export type ForecastDay = { day: string; high: ForecastCell; low: ForecastCell; rain: ForecastCell; humidity: ForecastCell };

const known = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

/** Today, tomorrow and the day after. Outside air is compared with the room's range; outside humidity is only printed. */
export function forecastDays(weather: WeatherForecast | null | undefined, thresholds: Pick<CultivationStrategyThreshold, "metric" | "lower" | "upper">[]): ForecastDay[] {
  if (!weather || !weather.configured || !weather.available) return [];
  const air = thresholds.find((t) => t.metric === "air_temperature_c");
  const upper = air?.upper ?? null, lower = air?.lower ?? null;
  const names = [L("오늘", "Today"), L("내일", "Tomorrow"), L("모레", "Day after tomorrow")];
  return weather.days.slice(0, 3).map((d, i) => ({
    day: names[i],
    high: known(d.t_max) ? { text: `${d.t_max}°C`, mark: upper !== null && d.t_max > upper ? L(`기준 ${upper} 넘음`, `over ${upper}`) : null } : { text: "-", mark: null },
    low: known(d.t_min) ? { text: `${d.t_min}°C`, mark: lower !== null && d.t_min < lower ? L(`기준 ${lower} 아래`, `under ${lower}`) : null } : { text: "-", mark: null },
    rain: known(d.precip_mm) ? { text: `${d.precip_mm} mm`, mark: d.precip_mm >= HEAVY_RAIN_MM ? L(`${HEAVY_RAIN_MM} mm 이상`, `${HEAVY_RAIN_MM} mm or more`) : null } : { text: "-", mark: null },
    humidity: known(d.rh_max) ? { text: `${d.rh_max}%`, mark: null } : { text: "-", mark: null },
  }));
}

export type Preparation = { id: "hot" | "cold" | "rain"; label: string; question: string };

/** What can be asked ahead of the marked days, one question for each kind of weather. */
export function preparations(days: readonly ForecastDay[]): Preparation[] {
  const out: Preparation[] = [];
  if (days.some((d) => d.high.mark)) out.push({ id: "hot", label: L("더위 대비 묻기", "Ask about heat"), question: "고추냉이 고온기 차광과 환기 관리" });
  if (days.some((d) => d.low.mark)) out.push({ id: "cold", label: L("추위 대비 묻기", "Ask about cold"), question: "고추냉이 저온기 보온 관리" });
  if (days.some((d) => d.rain.mark)) out.push({ id: "rain", label: L("비 대비 묻기", "Ask about rain"), question: "고추냉이 장마철 습도와 배수 관리" });
  return out;
}

/** Where the vents and the shade stand now, zone by zone, beside the forecast they matter for. */
export function openingsNow(actuators: readonly Pick<Actuator, "target" | "label" | "zoneId" | "state" | "effectiveValue" | "reportedValue" | "capability" | "health">[], zoneIds: readonly string[], zoneLabel: ZoneLabel): { zone: string; text: string }[] {
  const order = ["roof_vent", "side_vent", "shade_curtain"];
  return zoneIds.flatMap((id) => {
    const text = order
      .map((target) => actuators.find((a) => a.zoneId === id && a.target === target))
      .filter((a) => !!a)
      .map((a) => `${deviceShortLabel(a.target, a.label)} ${deviceStateText(a)}`)
      .join(", ");
    return text ? [{ zone: place(zoneLabel(id)), text }] : [];
  });
}
