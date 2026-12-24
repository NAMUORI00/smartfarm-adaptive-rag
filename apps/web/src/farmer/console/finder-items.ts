import type { CropCycle, FarmLayout } from "../../farm-spatial";
import type { Actuator, CultivationStrategyThreshold, DashboardSnapshot, FarmId, KnowledgeDocument, Metric } from "../../types";
import type { CameraFeed } from "../../video-api";
import type { BriefItem } from "../ai-brief";
import type { DeviceProgress } from "../device-progress";
import type { IconName } from "../FarmIcon";
import type { LogRow } from "./log-rows";
import type { ConsoleRoute, ConsoleView } from "./route";
import type { ConsoleCommand } from "./types";
import type { Searchable } from "./search";
import { feedHeadline, feedTitle } from "../camera-feeds.ts";
import { progressText } from "../device-progress.ts";
import { L, place, term } from "../i18n.ts";
import { firstDocument, libraryBooks, libraryEntries } from "../library-entries.ts";
import { deviceIcon, deviceLevel } from "../stage-cues.ts";
import { deviceName } from "./device-words.ts";
import { shortStamp, stamp } from "../time-format.ts";
import { placedWhat, urgencyWord } from "./brief-lines.ts";
import { byHarvest, harvestIsNear, harvestState } from "./harvest.ts";
import { incidents, openIncidents } from "./incidents.ts";
import { kindWord, plainTitle, plainWords } from "./library-model.ts";
import { capital, stateWord } from "./log-words.ts";
import { reading, sensorInDoubt } from "./readings.ts";

/**
 * Everything the search box knows, one entry per thing: its name, where it is,
 * what stands there now, and where it leads. The state is what the farm last
 * reported; an entry only opens a place, it never operates a machine.
 */
export type FinderTarget =
  | { to: "screen"; view: ConsoleView }
  | { to: "zone"; zoneId: string }
  | { to: "bed"; bedId: string; tier?: number }
  | { to: "device"; key: string }
  | { to: "reading"; key: string; zoneId: string }
  | { to: "camera"; cameraId: string }
  | { to: "todo"; id: string }
  | { to: "event"; kind: LogRow["kind"]; id: string }
  | { to: "guide"; documentId: string }
  | { to: "command"; id: string };

export type FinderTone = "plain" | "ok" | "info" | "attention" | "danger";
export type FinderItem = Searchable & {
  icon: IconName;
  tone?: FinderTone;
  /** Rests on an example camera, not on this farm's own footage. */
  example?: boolean;
  /** One of the first three places to look at. */
  first?: boolean;
  /** Its number on the plan and in the briefing; a forecast has none. */
  rank?: number;
  /** A machine that runs is drawn as a filled plate here too. */
  running?: boolean;
  /** The key that does the same. */
  keys?: string;
  target: FinderTarget;
};

/** The order groups keep when their best matches are equally good: what waits there comes before what stands there, and the farm before the library. */
export const GROUPS = ["screen", "command", "zone", "todo", "bed", "reading", "device", "camera", "event", "guide:official_agronomy", "guide:farm_sop", "guide:public_reference", "guide:peer_reviewed", "guide:simulated", "guide:other"];
export function groupTitle(id: string): string {
  if (id.startsWith("guide:")) return L(`자료실, ${kindWord(id.slice(6))}`, `Library, ${kindWord(id.slice(6))}`);
  switch (id) {
    case "recent": return L("최근에 연 곳", "Opened recently");
    case "screen": return L("화면", "Screens");
    case "zone": return L("구역", "Zones");
    case "bed": return L("베드", "Beds");
    case "reading": return L("측정값", "Readings");
    case "device": return L("설비", "Equipment");
    case "camera": return L("카메라", "Cameras");
    // The first three before anything is typed, and all of them once it is: one list, by the name it has on the first screen.
    case "urgent": case "todo": return L("먼저 볼 곳", "Look first");
    case "event": return L("기록", "Log");
    default: return L("명령", "Commands");
  }
}
/** How many of a group are listed before "more". */
export const groupLimit = (id: string) => (id.startsWith("guide:") ? 3 : 4);

/** What people call a screen besides its name on the bar, in both languages. */
const SCREEN_NAMES: Partial<Record<ConsoleView, string[]>> = {
  map: ["배치도", "첫 화면", "plan", "map"],
  climate: ["그래프", "추이", "차트", "graphs", "charts", "trends"],
  equipment: ["장치", "기계", "machines", "devices"],
  crops: ["작물", "수확 일정", "harvest schedule"],
  camera: ["영상", "CCTV", "video"],
  log: ["이력", "일지", "로그", "history", "records"],
  library: ["자료", "설명서", "매뉴얼", "문서", "책", "논문", "guides", "manual", "books", "papers"],
  business: ["손익", "장부", "가계부", "매출", "수입", "지출", "비용", "돈", "이익", "납품", "거래처", "전기료", "profit", "books", "sales", "costs", "money", "orders", "buyers"],
  wall: ["관제 화면", "전체 화면", "full screen"],
  report: ["보고서", "주간 요약", "인쇄", "weekly summary", "print"],
  settings: ["농장 정보", "알림", "options", "preferences"],
};
/** The same for a command, by its id. */
const COMMAND_NAMES: Record<string, string[]> = {
  chat: ["상담", "질문", "chat", "question"],
  handover: ["교대", "인계", "handover"],
  forecast: ["수확량", "수확량 예측", "예측", "전망", "yield", "forecast"],
  sale: ["판매", "지출", "장부", "매출", "sale", "cost", "books"],
  orders: ["납품", "주문", "거래처", "order", "delivery", "buyer"],
  work: ["오늘", "할 일", "오늘 할 일", "작업", "today", "to do", "tasks"],
  alarms: ["경보", "알람", "경고", "alarms", "alerts", "warnings"],
  address: ["주소", "링크", "공유", "보내기", "link", "share", "url"],
  refresh: ["새로고침", "reload"],
  theme: ["밝기", "다크 모드", "야간 화면", "dark mode", "light mode", "brightness"],
  // Whoever cannot read this language types the name of the one they can.
  lang: ["언어", "language", "English", "한국어"],
  tour: ["도움말", "사용 설명서", "help", "how to use"],
  keys: ["단축키", "키보드", "도움말", "hotkeys", "help"],
  home: ["처음", "소개", "start"],
};

/** What people call each machine besides its registered name, in both languages. */
const DEVICE_NAMES: Record<string, string[]> = {
  root_zone_chiller: ["근권 냉각기", "냉각기", "냉각", "칠러", "쿨러", "Root-zone chiller", "chiller", "cooler", "cooling"],
  heater: ["난방기", "난방", "히터", "heater", "heating"],
  irrigation_pump: ["관수 펌프", "펌프", "관수", "물 주기", "Irrigation pump", "pump", "irrigation", "watering"],
  ventilation_fan: ["환기팬", "환기", "팬", "환풍기", "Ventilation fan", "fan"],
  roof_vent: ["천창", "지붕창", "창문", "Roof vent", "window"],
  side_vent: ["측창", "옆창", "창문", "Side vent", "window"],
  shade_curtain: ["차광 커튼", "차광", "차광막", "커튼", "Shade curtain", "curtain"],
  air_temperature_sensor_reset: ["재배실 온도 센서", "공기 온도 센서", "온도 센서", "온도계", "Room temperature sensor", "Air temperature sensor", "thermometer"],
};
/** The same for readings. "EC" and "pH" alone mean the supply, the one the farm keeps a range for. */
const READING_NAMES: Record<string, string[]> = {
  air_temperature_c: ["재배실 온도", "실내 온도", "공기 온도", "기온", "온도", "Room temperature", "air temperature", "temperature"],
  relative_humidity_pct: ["상대 습도", "습도", "Relative humidity", "humidity", "RH"],
  root_zone_temperature_c: ["근권 온도", "뿌리 온도", "온도", "Root-zone temperature", "root temperature", "temperature"],
  substrate_moisture_pct: ["배지 수분", "수분", "Substrate moisture", "moisture"],
  substrate_temperature_c: ["배지 온도", "온도", "Substrate temperature", "temperature"],
  supply_ec_ds_m: ["공급 EC", "급액 EC", "EC", "양액 농도", "농도", "비료", "Supply EC", "nutrients", "fertilizer"],
  drain_ec_ds_m: ["배액 EC", "Drain EC"],
  ec_ms_cm: ["배지 EC", "Substrate EC"],
  supply_ph: ["공급 pH", "급액 pH", "pH", "산도", "Supply pH", "acidity"],
  drain_ph: ["배액 pH", "Drain pH"],
  ph: ["양액 pH", "Solution pH"],
  co2_ppm: ["CO₂", "이산화탄소", "탄산가스", "carbon dioxide"],
  ppfd_umol_m2_s: ["PPFD", "광량", "빛", "light"],
  solar_w_m2: ["일사량", "일사", "햇빛", "solar radiation"],
  irrigation_flow_l_min: ["관수 유량", "유량", "Irrigation flow", "flow"],
  irrigation_pressure_bar: ["관수 압력", "수압", "Irrigation pressure"],
  tank_level_pct: ["양액 탱크", "탱크 수위", "물탱크", "Tank level"],
  pump_current_a: ["관수 펌프 전류", "펌프 전류", "Pump current"],
  outside_wind_speed_m_s: ["바깥 풍속", "외부 풍속", "풍속", "바람", "Wind speed", "wind"],
  rain_detected: ["강우 감지", "강우", "비", "Rain"],
};
/** Measured outside the house once, though every zone's report repeats it: what there is of the weather. */
const OUTSIDE = new Set(["outside_wind_speed_m_s", "rain_detected", "solar_w_m2"]);

/** What else people call a crop or a sight on record. */
const ALSO: [on: RegExp, names: string[]][] = [
  [/고추냉이|와사비|wasabi/i, ["고추냉이", "와사비", "wasabi"]],
  [/물 고임|water on/i, ["누수", "물 샘", "leak"]],
];
const also = (...said: string[]) => ALSO.flatMap(([on, names]) => (said.some((text) => on.test(text)) ? names : []));
/** What a machine or a sensor in trouble is asked for by. */
const TROUBLE = ["고장", "이상", "점검", "faults", "problems", "broken"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function readingIcon(key: string): IconName {
  if (key === "rain_detected" || /humidity|moisture|irrigation|tank/.test(key)) return "water";
  if (/temperature/.test(key)) return "temperature";
  if (/ppfd|solar/.test(key)) return "sun";
  return "sensor";
}

/** A place as people type it: "B구역", "Zone B", and the letter alone. */
export function placeForms(label: string): string[] {
  const letter = /^(?:Zone )?([A-Z])(?:구역)?$/.exec(label.trim())?.[1];
  return letter ? [`${letter}구역`, `Zone ${letter}`, letter] : [label];
}

/**
 * A machine's state in the console's words (log-words.ts): a chiller, heater,
 * pump or fan runs or is stopped, a window is so far open, the shade so far
 * extended. A machine that reports a fault or does not answer says that
 * instead.
 */
export function deviceState(a: Actuator | null | undefined): { text: string; tone: FinderTone; on: boolean; percent: number | null } {
  const said = (text: string, tone: FinderTone = "plain") => ({ text, tone, on: false, percent: null });
  if (!a) return said(L("보고 없음", "No report"));
  if (a.health === "offline") return said(L("응답 없음", "No response"), "attention");
  if (a.health === "fault") return said(L("점검", "Needs service"), "attention");
  const { on, percent, text } = deviceLevel(a);
  if (text === L("보고 없음", "No report")) return said(text);
  return { text: capital(stateWord(a.target, percent ?? on)), tone: "plain", on, percent };
}

const modeWord = (a: Actuator | null | undefined) => (a?.mode === "manual" ? L("수동", "manual") : a?.mode === "scheduled" ? L("예약", "scheduled") : "");
/** A machine's state as a word to ask by: "100% 가동" is found by "가동". */
const plainState = (text: string) => text.replace(/\d+%| at /g, "").trim();

export type FinderData = {
  layout: FarmLayout;
  snapshot: DashboardSnapshot | null;
  connected: boolean;
  thresholds: CultivationStrategyThreshold[];
  cycles: CropCycle[];
  /** Whether the crop records were read: only then is a bed without one empty. */
  cyclesState: "loading" | "ready" | "failed";
  feeds: CameraFeed[] | null;
  brief: BriefItem[];
  events: LogRow[];
  progress: Record<string, DeviceProgress>;
  screens: { id: ConsoleView; label: string; icon: IconName; keys?: string }[];
  commands: ConsoleCommand[];
  zoneLabel: (id?: string | null) => string;
  /** How the screens print a reading ("18.0°C") and call a kind of event ("경보"). */
  say: { reading: (m: Metric) => string; event: (kind: LogRow["kind"]) => string; eventIcon: (kind: LogRow["kind"]) => IconName };
  now?: number;
};

export function finderItems(d: FinderData): FinderItem[] {
  const now = d.now ?? Date.now();
  const alerts = (d.snapshot?.alerts ?? []).filter((a) => a.status !== "resolved");
  const zoneName = (id?: string | null) => (id ? place(d.zoneLabel(id)) : "");
  const zoneForms = (id?: string | null) => (id ? placeForms(d.zoneLabel(id)) : []);
  const out: FinderItem[] = [];

  for (const s of d.screens) out.push({ id: `screen:${s.id}`, group: "screen", icon: s.icon, label: s.label, names: SCREEN_NAMES[s.id], kinds: ["화면", "screens"], keys: s.keys, target: { to: "screen", view: s.id } });

  for (const z of d.layout.zones) {
    // Alerts of one fault count once, and one that names no zone stands in all of them, as on the plan.
    const open = openIncidents(incidents(alerts.filter((a) => !a.zoneId || a.zoneId === z.id), []));
    out.push({
      id: `zone:${z.id}`, group: "zone", icon: "map", label: place(z.label), names: placeForms(z.label), kinds: ["구역", "zones"],
      ...(open.length
        ? { state: L(`경보 ${open.length}건`, `${open.length} ${open.length === 1 ? "alert" : "alerts"}`), tone: open[0].severity === "critical" ? "danger" as const : "attention" as const }
        : { state: L(`베드 ${z.bed_ids.length}개`, `${z.bed_ids.length} beds`) }),
      target: { to: "zone", zoneId: z.id },
    });
  }

  const growing = d.cycles.filter((c) => c.status === "growing"), cropsRead = d.cyclesState === "ready";
  for (const b of d.layout.beds) {
    const n = /\d+/.exec(b.label)?.[0] ?? "";
    const here = growing.filter((c) => c.bed_id === b.id);
    const near = here.map((c) => harvestState(c, now)).filter(harvestIsNear).sort(byHarvest)[0];
    out.push({
      id: `bed:${b.id}`, group: "bed", icon: "bed", label: place(b.label), where: zoneName(b.zone_id), places: zoneForms(b.zone_id),
      names: [n, `${n}번`, `베드 ${n}`, `Bed ${n}`], kinds: ["베드", "beds", ...(cropsRead && !here.length ? ["빈 베드", "빈 자리", "empty beds"] : [])],
      state: near ? near.text : here.length ? L(`${here.length}개 단 재배 중`, `${here.length} ${here.length === 1 ? "tier" : "tiers"} planted`) : cropsRead ? L("빈 베드", "Empty") : undefined,
      tone: near?.tone === "warn" ? "attention" : near ? "info" : "plain",
      target: { to: "bed", bedId: b.id },
    });
    for (const t of b.tiers) {
      const c = here.find((x) => x.tier === t.tier);
      const s = c ? harvestState(c, now) : null;
      const crop = c ? [...new Set([c.crop, c.cultivar])].filter(Boolean).map(term).join(" ") : "";
      out.push({
        id: `bed:${b.id}:${t.tier}`, group: "bed", icon: "crop", label: L(`${b.label} ${t.tier}단`, `${place(b.label)}, tier ${t.tier}`), where: zoneName(b.zone_id), places: zoneForms(b.zone_id),
        names: [
          `${n}-${t.tier}`, `${n}번 ${t.tier}단`, `Bed ${n} tier ${t.tier}`,
          ...(c ? [c.crop, c.cultivar, term(c.crop), term(c.cultivar), ...also(c.crop)].filter(Boolean) : []),
          // "수확" asks for what there is to cut before it asks for what was cut.
          ...(s && harvestIsNear(s) ? ["수확", "harvest", ...(s.phase === "before" ? [] : ["오늘 수확", "harvest today"])] : []),
        ],
        state: !c ? (cropsRead ? L("빈 단", "Empty tier") : undefined) : [L(`${crop} ${c.remaining_count}포기`, `${crop}, ${c.remaining_count} plants`), s && harvestIsNear(s) ? L(s.text, s.text.charAt(0).toLowerCase() + s.text.slice(1)) : ""].filter(Boolean).join(", "),
        tone: s?.tone === "warn" ? "attention" : "plain",
        // An empty tier is found by its own name only, so it never crowds out a planted one.
        quiet: !c, target: { to: "bed", bedId: b.id, tier: t.tier },
      });
    }
  }

  // The same reading of every zone stands together, and so does the same machine: "냉각기" is a question about both.
  const seen = new Set<string>();
  const metrics = d.snapshot?.metrics ?? [], kinds = [...new Set(metrics.map((m) => m.key))];
  for (const m of [...metrics].sort((a, b) => kinds.indexOf(a.key) - kinds.indexOf(b.key))) {
    if (!m.zoneId) continue;
    const outside = OUTSIDE.has(m.key);
    if (outside && seen.has(m.key)) continue;
    seen.add(m.key);
    const r = reading(m, d.thresholds, alerts, d.connected);
    const value = m.key === "rain_detected" ? (r.value > 0 ? L("비 옴", "Rain") : L("비 없음", "No rain")) : d.say.reading(m);
    out.push({
      id: `reading:${m.zoneId}:${m.key}`, group: "reading", icon: readingIcon(m.key), label: term(m.label),
      where: outside ? L("바깥", "Outside") : zoneName(m.zoneId), places: outside ? ["바깥", "Outside"] : zoneForms(m.zoneId),
      names: [...(READING_NAMES[m.key] ?? []), m.label, ...(outside ? ["날씨", "weather"] : [])],
      kinds: ["측정값", "센서", "readings", "sensors", ...(r.state === "suspect" ? ["센서 확인", ...TROUBLE] : [])],
      state: r.state === "suspect" ? L("센서 확인", "Check sensor")
        : r.state === "low" ? L(`${value}, 기준보다 낮음`, `${value}, below range`)
        : r.state === "high" ? L(`${value}, 기준보다 높음`, `${value}, above range`) : value,
      tone: r.state === "suspect" || r.state === "low" || r.state === "high" ? "attention" : "plain",
      target: { to: "reading", key: m.key, zoneId: m.zoneId },
    });
  }

  const machine = (key: string) => key.split(":").at(-1) ?? "", types = [...new Set(d.layout.devices.map((v) => machine(v.key)))];
  for (const v of [...d.layout.devices].sort((a, b) => types.indexOf(machine(a.key)) - types.indexOf(machine(b.key)))) {
    const a = d.snapshot?.actuators.find((x) => x.key === v.key) ?? null;
    const target = a?.target ?? machine(v.key);
    const probe = target === "air_temperature_sensor_reset";
    const air = probe ? d.snapshot?.metrics.find((m) => m.key === "air_temperature_c" && m.zoneId === v.zone_id) ?? null : null;
    const doubt = !!air && sensorInDoubt(air, alerts);
    const stands = deviceState(a), p = d.progress[v.key], trouble = doubt || stands.tone === "attention";
    out.push({
      id: `device:${v.key}`, group: "device", icon: deviceIcon(target), label: deviceName(target, v.label), where: zoneName(v.zone_id), places: zoneForms(v.zone_id),
      names: [...(DEVICE_NAMES[target] ?? []), v.label],
      kinds: ["설비", "장치", "기계", "equipment", "devices", ...(a && !probe ? [stands.text, plainState(stands.text), modeWord(a)].filter(Boolean) : []), ...(trouble ? TROUBLE : [])],
      // "No report" is what a machine without one says; before anything has come at all, nothing is said of it.
      state: !d.snapshot ? undefined : probe ? (doubt ? L("센서 확인", "Check sensor") : air ? d.say.reading(air) : L("보고 없음", "No report"))
        : p ? progressText(p) : stands.tone === "attention" ? stands.text : [stands.text, modeWord(a)].filter(Boolean).join(", "),
      tone: trouble || p?.state === "differs" ? "attention" : "plain",
      running: d.connected && !probe && stands.on, target: { to: "device", key: v.key },
    });
  }

  for (const f of d.feeds ?? []) {
    const line = feedHeadline(f);
    out.push({
      id: `camera:${f.id}`, group: "camera", icon: "camera", label: feedTitle(f), where: zoneName(f.zone_id), places: zoneForms(f.zone_id),
      names: [f.title, f.title_en ?? ""].filter(Boolean), kinds: ["카메라", "영상", "CCTV", "cameras", "video"],
      state: line.label, tone: line.tone === "warn" ? "attention" : "plain", example: f.synthetic, target: { to: "camera", cameraId: f.id },
    });
  }

  for (const [i, b] of d.brief.entries()) {
    // Named as the briefing names it, the zone in front; the zone stands beside only where the title leaves it out.
    const zoneId = b.anchor?.zoneId ?? null, zone = zoneName(zoneId), label = placedWhat(b, d.zoneLabel);
    out.push({
      id: `todo:${b.id}`, group: "todo", icon: b.tone === "info" ? "clock" : "warning", label, where: label.includes(zone) ? undefined : zone, places: zoneForms(zoneId),
      names: [b.what, b.todo, ...also(b.what)], kinds: ["먼저 볼 곳", "할 일", "look first", "to do", urgencyWord(b.tone), ...(b.alertId ? ["경보", "alerts"] : [])],
      state: urgencyWord(b.tone),
      tone: b.tone, example: b.example, first: i < 3, rank: i < 3 ? b.no : undefined, target: { to: "todo", id: b.id },
    });
  }

  // What still stands open comes before what is over, however long ago it began.
  const dayOf = (ms: number) => stamp(new Date(ms).toISOString()).slice(5, 10), today = dayOf(now), yesterday = dayOf(now - 86_400_000);
  for (const r of [...d.events].sort((a, b) => Number(!!b.open) - Number(!!a.open))) {
    const when = r.dateOnly ? stamp(r.at).slice(5, 10) : shortStamp(r.at, new Date(now));
    const day = when.includes(".") ? when.slice(0, 5) : today, [month, date] = day.split(".").map(Number);
    // How often an open fault was detected, or a camera saw the same thing again, is told in the log; here it is one record, as the bar counts it.
    const note = r.kind === "camera" || (r.kind === "alert" && r.open) ? "" : r.note ?? "";
    // A figure in what is said of it ("4분 동안", "0.12 kg") is no name to ask by.
    const words = [note, r.result].filter((text) => text && !/\d/.test(text));
    out.push({
      id: `event:${r.id}`, group: "event", icon: d.say.eventIcon(r.kind), label: r.text, where: [r.where === "-" ? "" : r.where, when, note].filter(Boolean).join(", "),
      places: placeForms(r.where), names: [...words, ...also(r.text, note)],
      kinds: [
        d.say.event(r.kind), "기록", "이력", "records", "events", "history", `${month}월 ${date}일`, `${date}일`, `${MONTHS[month - 1]} ${date}`,
        ...(day === today ? ["오늘", "today"] : day === yesterday ? ["어제", "yesterday"] : []),
      ],
      state: r.result, tone: r.tone, target: { to: "event", kind: r.kind, id: r.id },
    });
  }

  // A command that only opens a screen already listed ("벽걸이 화면 열기") would be the same row twice.
  for (const c of d.commands) if (!d.screens.some((s) => s.id === c.id)) out.push({ id: `command:${c.id}`, group: "command", icon: COMMAND_ICONS[c.id] ?? "chevron", label: c.label, names: COMMAND_NAMES[c.id], where: c.hint, kinds: ["명령", "commands"], keys: c.keys, target: { to: "command", id: c.id } });
  return out;
}

/** The library's own list, one entry a guide under the library's own heads. The name and the summary are looked through, not the pages. */
export function guideItems(documents: KnowledgeDocument[], farmId: FarmId): FinderItem[] {
  return libraryBooks(libraryEntries(documents, farmId)).map((e) => {
    const id = `guide:${e.evidenceClass ?? "other"}`;
    return {
      id: `guide:${e.id}`, group: GROUPS.includes(id) ? id : "guide:other", icon: e.pages ? "book" : "file", label: plainTitle(e.title),
      where: [e.issuer && plainWords(e.issuer), e.year].filter(Boolean).join(", "), kinds: ["자료", "자료실", "library", "guides", kindWord(e.evidenceClass)],
      text: e.summary && plainWords(e.summary), target: { to: "guide", documentId: firstDocument(e, documents) },
    };
  });
}

/** The pictures the console already uses for what a command does; any other command has an arrow. */
const COMMAND_ICONS: Record<string, IconName> = { chat: "advisor", handover: "records", work: "list", refresh: "refresh", theme: "moon", lang: "settings", tour: "help", keys: "help", home: "home" };

/* ------------------------------------------------ what was opened last */

/** Kept for the tab only, and only as names of things: never what was typed. */
export const RECENT_KEY = "farmer.finder.recent";
const RECENT_MAX = 8;

/** The list with one more thing opened: newest first, each thing once. Tasks and commands are not places, and a screen is always one key away. */
export function remember(ids: readonly string[], id: string | null): string[] {
  if (!id || /^(todo|command|screen):/.test(id)) return [...ids];
  return [id, ...ids.filter((x) => x !== id)].slice(0, RECENT_MAX);
}

/** What the address names, under the name the list keeps: the place the reader is at. */
export function placeId(route: ConsoleRoute | null): string | null {
  if (!route) return null;
  const { view, place: at, params } = route;
  if (at?.kind === "zone") return `zone:${at.zoneId}`;
  if (at?.kind === "bed") return `bed:${at.bedId}:${at.tier}`;
  if (at?.kind === "device") return `device:${at.key}`;
  if (view === "camera" && params.c) return `camera:${params.c}`;
  if (view === "log" && params.id) return `event:${params.id}`;
  return `screen:${view}`;
}

export function readRecent(storage: Pick<Storage, "getItem"> | null | undefined): string[] {
  try {
    const kept: unknown = JSON.parse(storage?.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(kept) ? kept.filter((x): x is string => typeof x === "string").slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}
