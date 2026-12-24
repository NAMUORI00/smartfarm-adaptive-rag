// Any screen may be printed, not only the shift sheet.
import "./console/print.css";
import { assetUrl } from "./asset-url";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FarmPlanList, planZones } from "./FarmPlan";
import { deviceName, machineCount } from "./console/device-words";
import { quietCameras } from "./console/camera-quiet";
import { marksOn, useDayList } from "./console/day-list";
import { markedIds } from "./console/day-marks";
import { unreadList, worstOf } from "./console/record-state";
import { cameraRecordsText, camerasText, sourceText } from "./console/settings-words";
import type { RecordStates } from "./console/record-state";
import { UrgentNotice, useUrgentAlerts } from "./console/brief-notice";
import { numbered, planPins, useJobNumbers } from "./console/brief-numbers";
import { briefShown, keepMark, markBrief, readMark, standAgain } from "./console/brief-return";
import type { BriefMark } from "./console/brief-return";
import { addTold, calling, joinedTo, occurrences, readTold, untold, urgentNames, urgentTitle } from "./console/brief-urgent";
import { canCheck, checkId, checkLine, doneCount } from "./console/field-check";
import { useFieldChecks } from "./console/FieldCheck";
import { Guard } from "./console/Guard";
import { Waiting } from "./console/Waiting";
import { PanelTabs, PlaceBar } from "./console/PlacePanel";
import { byHarvest, harvestState } from "./console/harvest";
import { pressOf, shortcutFor } from "./console/shortcuts";
import type { ShortcutAction } from "./console/shortcuts";
import { LOG_FROM, logRows } from "./console/log-rows";
import type { LogRow } from "./console/log-rows";
import { sections, TabBar, TopBar } from "./console/Shell";
import { HousePlan } from "./console/Plan";
import type { PlanLayers } from "./console/Plan";
import { PlanTools } from "./console/PlanTools";
import { NudgeNote, WorkPanel } from "./console/WorkPanel";
import type { PanelTab } from "./console/WorkPanel";
import type { ConsoleCommand, ConsoleGo, ConsoleScreenProps } from "./console/types";
import { Readouts } from "./console/Readouts";
import { RecentEvents } from "./console/RecentEvents";
import { formatRoute, isLostHash, parseRoute, reportBack } from "./console/route";
import type { ConsolePlace, ConsoleRoute, ConsoleView } from "./console/route";
import { questionName } from "./console/chat-past";
import { FarmIcon } from "./FarmIcon";
import { OperatingPanel } from "./OperatingPanel";
import { controlInFlight, forgetControl, pendingControls, pendingItemId, rememberControl, sendControl, unconfirmedControls } from "./pending-controls";
import type { PendingControl } from "./pending-controls";
import { replaying } from "./replaying";
import type { FarmRuntime } from "./useFarmRuntime";
import { usePatrolEvents } from "./usePatrolEvents";
import { useCameraFeeds } from "./useCameraFeeds";
import { eventText, eventTitle, feedHeadline, feedTitle, feedTone, openCameraEvents } from "./camera-feeds";
import { shortAlertTitle } from "./todo-engine";
import { cameraSummary, openPatrolCount } from "./camera-state";
import { deviceSpec, PLANTS_DRAWN, stageCues } from "./stage-cues";
import type { Cue, DeviceSpec } from "./stage-cues";
import { writeLastSeen, sinceSummary } from "./since-summary";
import { daysUntil, suggestedQuestions } from "./suggestions";
import { backendText, getLang, L, place, term } from "./i18n";
import { deviceReach } from "./control-gate";
import { progressText, trackProgress } from "./device-progress";
const Climate = later(() => import("./console/Climate"));
const Equipment = later(() => import("./console/Equipment"));
const Crops = later(() => import("./console/Crops"));
const EventBook = later(() => import("./console/EventBook"));
const Business = later(() => import("./console/Business"));
const Wall = later(() => import("./console/Wall"));
const Finder = later(() => import("./console/Finder"));
const ShortcutHelp = later(() => import("./console/ShortcutHelp"));
// The first screen needs none of these; the ones a single press opens are fetched right after it.
const reportFile = once(() => import("./ReportAssist"));
const ChatPanel = later(() => import("./ChatPanel").then((m) => ({ default: m.ChatPanel })));
const DocReader = later(() => import("./DocReader").then((m) => ({ default: m.DocReader })));
const HandoverNote = later(() => reportFile().then((m) => ({ default: m.HandoverNote })));
const WeeklyReport = later(() => reportFile().then((m) => ({ default: m.WeeklyReport })));
const Tutorial = later(() => import("./Tutorial").then((m) => ({ default: m.Tutorial })));
const Settings = later(() => import("./Settings").then((m) => ({ default: m.Settings })));
const ModuleMap = later(() => import("./ModuleMap").then((m) => ({ default: m.ModuleMap })));
// Fetched soon after the first screen: the alerts must open even when the line has just dropped.
const AlarmDesk = later(() => import("./console/AlarmDesk"));
const FarmModel = later(() => import("./FarmModel").then((m) => ({ default: m.FarmModel })));
const FarmBench = later(() => import("./FarmBench").then((m) => ({ default: m.FarmBench })));
// The 3D is fetched when a pointer or the keyboard comes to what opens it, so it is there by the press.
const modelAhead = fetchAhead(FarmModel.load), benchAhead = fetchAhead(FarmBench.load);
const towardPlace = (e: { target: EventTarget }) => { if ((e.target as Element).closest?.('[data-item^="bed:"], [data-item^="device:"]')) benchAhead(); };
const CameraView = later(() =>
  import("./CameraView").then((m) => ({ default: m.CameraView })),
);
// The library is its own page: its list and reader load when it is opened.
const Library = later(() =>
  import("./Library").then((m) => ({ default: m.Library })),
);
import { advisorTurnAt, cycleAt, selectedBed } from "../farm-spatial";
import type { CropCycle, FarmLayout, FarmSelection } from "../farm-spatial";
import type {
  Actuator,
  Alert,
  Approval,
  ControlDraft,
  Farm,
  KnowledgeDocument,
} from "../types";
import { createControlProposal, getApprovals, getKnowledge, acknowledgeOperationCase } from "../api";
import { controlRequestKey } from "../control-request-key";
import { controlDraftCanBeReviewed } from "../control-progress";
import { actuatorForControl } from "../operator-ui";
import {
  incidentContextForTarget,
} from "../operation-cases";
import { kept, readIds, TOUR_KEY, visit } from "./storage";
import { shortStamp, stamp } from "./time-format";
import { farmDay } from "./formats";
import { toClipboard } from "./clipboard";
import { setTheme, usePrefs } from "./Prefs";
import { cameraCounts, cameraFinding, cameraLabel, loadDemoCameras } from "./demo-cameras";
import { choiceKey, expectedKg, forecastQuestion, forecastRows, kgRange, partKey, readChoice } from "./console/crop-forecast";
import { cropRows } from "./console/crop-rows";
import { useOrderWatch } from "./console/order-watch";
import { outlooks } from "./console/outlook";
import { metricPrecision } from "./sensor-links";
import { buildBrief, isPutAway, mendedItems, placeAndTitle, townName } from "./ai-brief";
import type { BriefItem } from "./ai-brief";
import { AiBrief, WorkPlanList } from "./AiBrief";
import { useInSteps } from "./in-steps";
import { Coming, later } from "./later";
import { once } from "./once";
import { useAlertAdvice } from "./useAlertAdvice";
import { diseaseWatch as fetchDiseaseWatch, getAiPrivacy, harvestGuide, saveFarmLocation, setAiPrivacy, weatherForecast } from "./assist-api";
import { notifySupport, showNotification } from "./notify";
import type { NotifySupport } from "./notify";
import { growthDisplay, growthText, guideMonths, plantScale } from "./growth-display";
import type { DiseaseWatch, WeatherForecast } from "./assist-api";
import { briefOrder, deviceStateText as deviceWords, nextHarvest, placedWhat } from "./console/brief-lines";
import { capital, linkWord } from "./console/log-words";
import { firstAlert, incidentName, incidents, incidentsText, openIncidents } from "./console/incidents";
import type { Incident } from "./console/incidents";
import { changeFailure, changeSaid } from "./console/work-change";
import { placeText, savePlace } from "./console/work-form";
import { changeGate, gateText } from "./console/work-gate";
import { machineText } from "./console/work-health";
import { endOf, endsToTell, givenUpText, lookUp, lookupText, refusedAgain, settled } from "./console/work-recheck";
import { replyKind } from "./console/work-reply";
import type { LibraryFocus } from "./Library";
import type { ReaderTarget } from "./DocReader";
import { cameraWorkDone, workPlan, workText } from "./report-lines";
import { outcomeWord, recordTitle } from "./console/camera-model";
import { RefNote } from "./RefNote";
import type { DemoCameraManifest } from "./demo-cameras";
import { fetchAhead } from "./fetch-ahead";
import { reducedMotion, useStill } from "./motion";
import {
  controlProvenance,
  deviceRevision,
  latestObservedAt,
  observationProblem,
  relevantObservationKey,
} from "./workspace-state";
type Task = PanelTab | "advisor" | null;
/** Opening an address is not a press: until the first one the reader has not been anywhere, and nothing takes the keyboard. */
let pressed = false;
for (const kind of ["pointerdown", "keydown"]) window.addEventListener(kind, () => { pressed = true; }, { capture: true, once: true });
/** The settings line under the farm location: the place, and tomorrow's forecast when it came. */
function forecastNote(weather: WeatherForecast | null): string {
  if (!weather || !weather.configured) return L("위치를 정하면 내일 예보와 재배실 기준을 비교해 알립니다.", "With a location, tomorrow's forecast is compared with the room's range.");
  const where = townName(weather.location?.label ?? ("label" in weather ? weather.label : ""));
  if (!("days" in weather) || !weather.available) return L(`현재: ${where}. 예보를 받지 못했습니다.`, `Now: ${where}. The forecast could not be fetched.`);
  const day = weather.days[1] ?? weather.days[0];
  const hi = day?.t_max, lo = day?.t_min, rain = day?.precip_mm;
  const parts = [
    typeof hi === "number" ? L(`최고 ${hi}°C`, `high ${hi}°C`) : null,
    typeof lo === "number" ? L(`최저 ${lo}°C`, `low ${lo}°C`) : null,
    typeof rain === "number" ? L(`비 ${rain}mm`, `rain ${rain} mm`) : null,
  ].filter(Boolean).join(", ");
  const when = weather.days[1] ? L("내일", "Tomorrow") : L("오늘", "Today");
  return parts ? L(`현재: ${where}. ${when} ${parts}`, `Now: ${where}. ${when}: ${parts}`) : L(`현재: ${where}`, `Now: ${where}`);
}

/** Viewport class, same breakpoints as farmer.css: the plan becomes a list on phones, and on tablets whenever the panel is open. */
function useMedia(query: string) {
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setNarrow(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return narrow;
}
/** Why something did not arrive. The server words it in Korean; an English screen says it in its own words. */
function faultText(error: string): string {
  const said = backendText(error);
  return getLang() === "en" && /[가-힣]/.test(said) ? L("", "The farm's server is not answering as it should.") : said;
}
/** Why something was not done, in the reader's language. What cannot be said in it is not shown half-foreign. */
function refusalText(e: unknown): string {
  const said = backendText(e instanceof Error ? e.message : String(e));
  return /[가-힣]/.test(said) === (getLang() === "ko") ? said : L("서버가 받아들이지 않았습니다.", "The farm's server did not accept it.");
}
const defaultFarm: Farm = {
  id: "farm-wasabi-a",
  name: "우리 농장",
  location: "재배동",
  crop: "고추냉이",
  cultivar: "",
  cultivationSystem: "다단식 재배",
  productionGoal: "",
  profileId: "",
  growthStage: "",
  lotId: "",
  nextHarvest: "",
  status: "stable",
};
/**
 * Where the dashboard opens when entered from the first page: a bed (a given
 * tier, with the advisor), a device (on its state tab), a zone (with the
 * advisor), the advisor, the cameras (at the question put to two cameras) or
 * the library.
 */
export type StartIntent =
  | { kind: "bed"; bedId: string; tier?: number; chat?: boolean; tab?: "state" | "devices" | "crop" | "records" }
  | { kind: "device"; zoneId: string; key: string; tab?: "state" }
  | { kind: "zone"; zoneId: string; chat?: boolean }
  | { kind: "chat" }
  | { kind: "camera"; focus?: "multiview" }
  | { kind: "library" };

export function FarmerWorkspace({
  runtime: r,
  onLegacy,
  initialView = "map",
  onHome,
  start,
}: {
  runtime: FarmRuntime;
  onLegacy: () => void;
  initialView?: "map" | "research";
  onHome?: () => void;
  start?: StartIntent;
}) {
  const { selection, setSelection } = r;
  const farm: Farm = { ...defaultFarm, ...r.layout?.farm };
  const [task, setTask] = useState<Task>(null),
    [contrast, setContrast] = useState(() => kept.get("farmer.contrast") === "true");
  const [visited, setVisited] = useState<Task[]>([]);
  const [zoneFocus, setZoneFocus] = useState<string | null>(null);
  useEffect(() => { kept.set("farmer.contrast", String(contrast)); }, [contrast]);
  // The alert desk is fetched ahead: it has to open even when the connection is what failed.
  useEffect(() => { void AlarmDesk.load().catch(() => undefined); }, []);
  // What a key opens has no time to wait for its file: fetched once the first screen stands.
  useEffect(() => {
    const id = window.setTimeout(() => { for (const part of [ChatPanel, WeeklyReport, HandoverNote, DocReader, Finder, ShortcutHelp]) void part.load().catch(() => undefined); }, 2500);
    return () => window.clearTimeout(id);
  }, []);
  const [question, setQuestion] = useState(""),
    [message, setMessage] = useState(""),
    [sources, setSources] = useState<KnowledgeDocument[]>([]),
    [sourceIds, setSourceIds] = useState<string[]>([]);
  const [pending, setPending] = useState<PendingControl | null>(null),
    [executing, setExecuting] = useState(false),
    /** A question to put again once the newest reading of the farm is on screen, and what to say with it. */
    [again, setAgain] = useState<{ asked: PendingControl; text: string } | null>(null),
    [sourceLoading, setSourceLoading] = useState(false);
  useEffect(() => {
    // Left while a change was on its way and come back to: its answer is still awaited, not unknown.
    const flying = pendingControls(r.farmId).find((p) => controlInFlight(p.requestId));
    if (flying) { setPending({ ...flying, uncertain: false }); void follow(flying, controlInFlight<Approval>(flying.requestId)!); return; }
    const saved = unconfirmedControls(r.farmId)[0];
    if (saved) setPending({ ...saved, uncertain: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const executionLock = useRef(false),
    /** The place whose panel is on screen now: an answer can come after the person has walked on. */
    boxPlace = useRef<{ zone: string | null; device: string | null }>({ zone: null, device: null }),
    reviewed = useRef(""),
    panelRef = useRef<HTMLDivElement>(null);
  const bed = selectedBed(r.layout, selection),
    cycle = cycleAt(r.cycles, selection),
    snapshot = r.snapshot;
  const selectedZone = bed?.zone_id ?? zoneFocus;
  // Plant size in the 3D model: a growth record, else the days since planting against the
  // harvest date or, with no date, the shortest period the growing guides give for the crop.
  const [guidePeriod, setGuidePeriod] = useState<Record<string, number | null>>({});
  const cropKey = (c: { crop: string; harvest_part: string }) => `${c.crop}|${c.harvest_part}`;
  useEffect(() => {
    const need = new Map<string, string>();
    for (const c of r.cycles) {
      if (c.status === "growing" && !c.latest_observation && !c.planned_harvest_from && !(cropKey(c) in guidePeriod) && !need.has(cropKey(c))) need.set(cropKey(c), c.id);
    }
    if (!need.size) return;
    const ctrl = new AbortController();
    void (async () => {
      for (const [key, id] of need) {
        const months = await harvestGuide(r.farmId, id, ctrl.signal).then((g) => guideMonths(g.passages)).catch(() => null);
        if (ctrl.signal.aborted) return;
        setGuidePeriod((now) => ({ ...now, [key]: months }));
      }
    })();
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.farmId, r.cycles]);
  const plantScales = useMemo(() => {
    const out: Record<string, number> = {};
    for (const c of r.cycles) {
      const g = growthDisplay(c, Date.now(), guidePeriod[cropKey(c)]);
      if (g) out[c.id] = plantScale(g);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.cycles, guidePeriod]);
  /** A zone's name. Until the layout comes its id tells it ("zone-b"); without a zone it is the farm. */
  const zoneLabel = (id?: string | null) => {
    const letter = id?.match(/^zone-([a-z])$/)?.[1].toUpperCase();
    return place(r.layout?.zones.find((z) => z.id === id)?.label ?? (letter ? `${letter}구역` : L("농장", "Farm")));
  };
  const metrics =
    snapshot?.metrics.filter(
      (m) => !selectedZone || !m.zoneId || m.zoneId === selectedZone,
    ) ?? [];
  const alerts = (snapshot?.alerts ?? [])
    .filter((a) => a.status !== "resolved")
    .sort(
      (a, b) =>
        ({critical:3,warning:2,info:1}[b.severity] - {critical:3,warning:2,info:1}[a.severity]) || Number(b.kind === "sensor_health")-Number(a.kind === "sensor_health") || Date.parse(a.occurredAt ?? "")-Date.parse(b.occurredAt ?? ""),
    );
  // The first screen is the whole farm; a zone or a bed is chosen by the farmer, never for them.
  // One device alone on the workbench (actuator key `zone:target`).
  const [deviceStage, setDeviceStage] = useState<string | null>(null);
  const stage: "overview" | "zone" | "bed" | "device" = deviceStage ? "device" : selection ? "bed" : selectedZone ? "zone" : "overview";
  // A bed or a device is shown in 3D, or on the plan where it stands. On a phone the panel comes
  // first and the 3D opens only when it is asked for: the screen is narrow, and a drawing that turns under the finger would stop the page from being scrolled.
  const [flat, setFlat] = useState(false);
  const [phoneStage, setPhoneStage] = useState(false);
  const { theme, resolved, lang, setLang } = usePrefs();
  const { still } = useStill();
  // "연구 모듈 표시": tags on the exact spots the research code runs. Off by default so a farmer sees a clean screen.
  const [showModules, setShowModules] = useState(() => kept.get("farmer.showModules") === "true");
  useEffect(() => { kept.set("farmer.showModules", String(showModules)); }, [showModules]);
  // First visit: a short tour over the real screen, once; "?" replays it.
  const [tourSeen, setTourSeen] = useState(() => !!kept.get(TOUR_KEY));
  const [tourOpen, setTourOpen] = useState(false);
  // "Since you last looked" is kept for the next visit, written when the tab goes away.
  useEffect(() => {
    const leave = () => writeLastSeen(r.farmId);
    const save = () => { if (document.visibilityState === "hidden") leave(); };
    document.addEventListener("visibilitychange", save);
    window.addEventListener("pagehide", leave);
    return () => { document.removeEventListener("visibilitychange", save); window.removeEventListener("pagehide", leave); leave(); };
  }, [r.farmId]);
  const zoneAlerts = alerts.filter(
    (a) => !selectedZone || !a.zoneId || a.zoneId === selectedZone,
  );
  const turn = selection
      ? advisorTurnAt(r.turns, selection, cycle?.id)
      : [...r.turns].reverse().find((t) => t.status === "complete" && !t.queryContext?.bedId && (selectedZone ? t.queryContext?.zoneScopeMode === "focused" && t.queryContext.selectedZoneIds.includes(selectedZone) : t.queryContext?.zoneScopeMode === "all"));
  const superseded = new Set(r.turns.map((t) => t.stateReview?.previous_response_id).filter(Boolean));
  // An answer opened from the library (one that used a guide): kept in the thread and brought into view.
  const [focusAnswer, setFocusAnswer] = useState<string | null>(null);
  const placeTurns = r.turns
    .filter((t) => t.status === "complete" && t.id !== turn?.id && (selection ? t.queryContext?.bedId === selection.bedId : selectedZone ? t.queryContext?.zoneScopeMode === "focused" && t.queryContext.selectedZoneIds.includes(selectedZone) && !t.queryContext?.bedId : t.queryContext?.zoneScopeMode === "all"));
  const recentTurns = placeTurns.filter((t) => !(t.responseId && superseded.has(t.responseId))).slice(-4);
  const focusedTurn = focusAnswer ? placeTurns.find((t) => t.responseId === focusAnswer) : undefined;
  const chatHistory = focusedTurn && !recentTurns.includes(focusedTurn) ? [focusedTurn, ...recentTurns] : recentTurns;
  const label =
    bed && selection ? L(`${bed.label}, ${selection.tier}단`, `${place(bed.label)}, tier ${selection.tier}`) : selectedZone ? zoneLabel(selectedZone) : L("농장 전체", "Whole farm");
  // One short status line for the selected place, in the same words as the hero.
  const zoneTone = !r.connected
    ? "attention"
    : zoneAlerts.some((a) => a.severity === "critical")
      ? "danger"
      : zoneAlerts.length || observationProblem(metrics)
        ? "attention"
        : "ok";
  const zoneStatus = !r.connected
    ? L("수신 끊김", "Disconnected")
    : zoneAlerts[0]
      ? term(shortAlertTitle(zoneAlerts[0].title))
      : observationProblem(metrics)
        ? L("값 확인 필요", "Check readings")
        : L("이상 없음", "No issues");
  const thresholds =
    r.strategies?.versions.find(
      (v) => v.versionId === r.strategies?.activeVersionId,
    )?.thresholds ?? [];
  const obsKey =
    snapshot && bed
      ? relevantObservationKey(
          snapshot,
          bed.zone_id,
          turn?.stateReview?.mode === "selective",
        )
      : "";
  useEffect(() => {
    if (
      !r.connected ||
      !snapshot ||
      !turn?.responseId ||
      !turn.stateReview ||
      turn.stateReview.mode !== "selective" ||
      !bed ||
      r.busy ||
      ["needs_confirmation", "stale"].includes(turn.stateReview.status)
    )
      return;
    const key = `${turn.responseId}:${obsKey}`;
    if (reviewed.current === key) return;
    reviewed.current = key;
    void r.recheck(turn.responseId).catch((e) => setMessage(`${L("답을 지금 값으로 다시 확인하지 못했습니다.", "The answer could not be checked against the values now.")} ${refusalText(e)}`));
  }, [turn?.responseId, obsKey, r.busy]);

  useEffect(() => {
    panelToTop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedZone, selection?.bedId, selection?.tier]);
  // A tier picked on the chosen bed: the 3D moves in to that tier alone.
  const [tierZoom, setTierZoom] = useState(false);
  const narrow = useMedia("(max-width: 899px)");
  const phone = useMedia("(max-width: 599px)");
  // Room for the advisor beside another section: an answer being read stays open when the library or the settings are.
  const wide = useMedia("(min-width: 1280px)");
  const [chatOpen, setChatOpen] = useState(false);
  // What went wrong with a question is said beside the question, not over the drawing as well.
  const [chatError, setChatError] = useState("");
  // The section on screen (console/Shell.tsx names them); a zone, a bed or a device opens inside "map".
  // What the address asked for when the console opened. A section is on from the first moment; a zone, a bed or a
  // device is looked up in the layout first.
  const [asked] = useState(() => (start || initialView !== "map" || typeof window === "undefined" ? null : parseRoute(window.location.hash)));
  const [view, setView] = useState<ConsoleView>(asked?.view ?? initialView);
  // What the open section remembers in its address: chosen readings, filters, a period.
  const [params, setParams] = useState<Record<string, string>>(asked && !(asked.place && asked.view === "map") ? asked.params : {});
  // The evidence reader: a cited passage shown inside its document, beside the chat on a wide screen.
  const [reader, setReader] = useState<ReaderTarget | null>(null);
  // The library opens at a document when the reader points there.
  const [libraryFocus, setLibraryFocus] = useState<LibraryFocus | null>(null);
  useEffect(() => {
    // A visitor sent to a particular place from the first page is not stopped by the tour.
    if (start || tourSeen || tourOpen || view !== "map" || stage !== "overview" || !r.layout || !snapshot) return;
    void Tutorial.load().catch(() => undefined);
    // Wait a moment so the drawing is laid out before the tour measures it.
    const id = window.setTimeout(() => setTourOpen(true), 800);
    return () => window.clearTimeout(id);
  }, [tourSeen, tourOpen, view, stage, r.layout, snapshot]);
  const [cameraFocus, setCameraFocus] = useState<string | null>(asked?.view === "camera" ? asked.params.c ?? null : null);
  const [demoCameras, setDemoCameras] = useState<DemoCameraManifest | null>(null);
  useEffect(() => { void loadDemoCameras().then(setDemoCameras); }, []);
  // The brief column: what to look at first, today's work in walking order, or the shift handover.
  const [briefTab, setBriefTab] = useState<"brief" | "work" | "handover">("brief");
  const [handoverHours, setHandoverHours] = useState<12 | 24>(12);
  const today = farmDay();
  const doneToday = useDayList(r.farmId, "workDone", today), putAwayToday = useDayList(r.farmId, "briefHidden", today);
  const [acking, setAcking] = useState<string[]>([]);
  /** The bubbles closed in this visit, by what they were about. */
  const [dismissed, setDismissed] = useState<string[]>(() => readIds(visit.get("farmer.nudgeDismissed")));
  // Reference helpers the brief reads: sensor records against guide conditions, and the forecast.
  const [disease, setDisease] = useState<DiseaseWatch | null>(null);
  const [weather, setWeather] = useState<WeatherForecast | null>(null);
  useEffect(() => {
    let stop = false;
    const load = () => {
      void fetchDiseaseWatch(r.farmId).then((d) => { if (!stop) setDisease(d); }).catch(() => undefined);
      void weatherForecast(r.farmId).then((w) => { if (!stop) setWeather(w); }).catch(() => undefined);
    };
    load();
    const id = window.setInterval(load, 10 * 60 * 1000);
    return () => { stop = true; window.clearInterval(id); };
  }, [r.farmId]);
  // Farm-only records may go to the outside AI only with this consent (settings).
  const [privateRemote, setPrivateRemote] = useState(false);
  // Not known is not "off": the settings say so and ask again.
  const [consentLost, setConsentLost] = useState(false);
  const readConsent = () => { void getAiPrivacy(r.farmId).then((p) => { setPrivateRemote(p.allow_private_remote); setConsentLost(false); }).catch(() => setConsentLost(true)); };
  useEffect(readConsent, [r.farmId]); // eslint-disable-line react-hooks/exhaustive-deps
  // Browser notifications for a new top item while the tab is in the background (opt-in, this device only).
  const [notify, setNotify] = useState(() => kept.get("farmer.notify") === "true");
  // No notifications in this browser, or refused for this site: the switch says so instead of turning off silently.
  const [notifyState, setNotifyState] = useState<NotifySupport>(() => notifySupport());
  const [sending, setSending] = useState<string | null>(null);
  const [location, setLocation] = useState({ label: "", latitude: "", longitude: "" });
  // The saved farm location fills the form once, so it can be read and corrected.
  useEffect(() => {
    const saved = weather && weather.configured ? weather.location : undefined;
    if (saved) setLocation((now) => (now.label || now.latitude || now.longitude ? now : { label: saved.label, latitude: String(saved.latitude), longitude: String(saved.longitude) }));
  }, [weather]);
  const [expandedReading, setExpandedReading] = useState<string | null>(null);
  const [readingsOpen, setReadingsOpen] = useState(false);
  // `zone:target#nonce` — a fresh nonce re-opens the same device from a reading row.
  const [deviceFocus, setDeviceFocus] = useState<string | null>(null);
  const patrol = usePatrolEvents(r.farmId);
  // Which of the farm's lists have come: one that did not is never counted, copied or printed as none.
  const records: RecordStates = { ...r.lists, crops: r.cyclesState, camera: patrol.read };
  const patrolOpen = openPatrolCount(patrol.events);
  // The cameras the server receives and reads; a record they raise is fetched as soon as it is counted.
  const feeds = useCameraFeeds(r.farmId);
  // A camera without a picture raises no record: it is named by itself. Without the list nobody knows, which is not "all well".
  const quiet = quietCameras(feeds.live ?? []), feedsLost = !feeds.list && !!feeds.error && !feeds.error.includes("(404)");
  const feedRecords = (feeds.live ?? []).reduce((n, c) => n + c.open_events, 0);
  useEffect(() => { if (feedRecords) void patrol.reload(); }, [feedRecords]); // eslint-disable-line react-hooks/exhaustive-deps
  // What opened the advisor gets the focus back when it closes.
  const chatOpener = useRef<HTMLElement | null>(null);
  const chatRef = useRef<HTMLElement>(null);
  const tab: PanelTab = task === null || task === "advisor" ? "state" : task;
  // One whose end the farm's list already tells is not without an answer any more; the effect after recheck() puts it away.
  const unanswered = unconfirmedControls(r.farmId), unconfirmed = unanswered.filter((p) => !endOf(r.approvals, p.requestId));
  function closeChat() {
    setChatOpen(false); setFocusAnswer(null);
    const opener = chatOpener.current;
    requestAnimationFrame(() => (opener?.isConnected ? opener : document.querySelector<HTMLElement>(".con-chat-btn, .con-chat-tab"))?.focus());
  }
  /** The top of the column: its own body scrolls, or on a phone the whole column does. */
  function panelToTop() {
    panelRef.current?.scrollTo({ top: 0 });
    panelRef.current?.closest(".con-panel")?.scrollTo({ top: 0 });
  }
  function open(next: Task) {
    if (next === "advisor") {
      if (!chatOpen) chatOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setChatOpen(true);
      // On a phone a source left open would hide the answer that is being asked for.
      if (narrow) setReader(null);
      setVisited(v => v.includes("advisor") ? v : [...v, "advisor"]);
      requestAnimationFrame(() => chatRef.current?.focus());
      return;
    }
    setTask(next);
    if (next) setVisited(v => v.includes(next) ? v : [...v, next]);
    panelToTop();
    setMessage("");
    requestAnimationFrame(() => {
      const target =
        document.querySelector<HTMLElement>(`[data-tab="${next ?? "state"}"]`) ??
        panelRef.current;
      if (pressed) target?.focus({ preventScroll: true });
    });
  }
  /** To the farm drawing from another section, whose filters and choices do not come along in the address. */
  function leaveSection() {
    // On a phone the advisor and a source fill the screen: the place opened under them comes into view.
    if (narrow) { setChatOpen(false); setReader(null); }
    if (view !== "map") setParams({});
    setView("map");
  }
  function choose(s: FarmSelection, zoomTier = false) {
    setTierZoom(zoomTier || (s.bedId === selection?.bedId && tierZoom));
    setZoneFocus(null);
    setSelection(s);
    setDeviceStage(null);
    leaveSection();
    setSourceIds([]);
    setQuestion("");
    setMessage("");
    if (!task) setTask("state");
  }
  /** A zone's equipment list, or one device alone on the workbench with its control open. */
  function chooseDevice(zoneId: string, key?: string) {
    setSelection(null);
    setZoneFocus(zoneId);
    setMessage("");
    leaveSection();
    setDeviceStage(key ?? null);
    if (key) setDeviceFocus(`${key}#${Date.now()}`);
    open("devices");
  }
  /** Puts the question for a change, against the farm as it is now. One put again keeps its number: should an earlier sending still arrive, the farm takes the two as one. */
  function putQuestion(draft: ControlDraft, before?: PendingControl, text = "") {
    if (!snapshot) return;
    if (!controlDraftCanBeReviewed(draft, alerts.map((a) => a.occurrenceId))) {
      setPending(null);
      return setMessage([text, L("상태가 변경되었습니다. 다시 확인한 뒤 조절하세요.", "The status has changed. Check again before adjusting.")].filter(Boolean).join(" "));
    }
    // One still on record without its machine's answer goes on as it was asked, or the farm would refuse it as another request.
    const onRecord = !!before && unconfirmed.some((p) => p.requestId === before.requestId);
    setPending({
      draft,
      revision: deviceRevision(actuatorForControl(snapshot.actuators, draft.target, draft.zoneId), snapshot),
      requestId: before?.requestId ?? crypto.randomUUID(),
      context: onRecord ? before.context : draft.origin === "manual" ? incidentContextForTarget(snapshot.incidents, draft.target, draft.zoneId) : null,
      onRecord: onRecord || undefined,
      earlier: before?.earlier || before?.uncertain || undefined,
      round: before && (before.round ?? 0) + 1,
    });
    setMessage(text);
  }
  useEffect(() => { if (again) { setAgain(null); putQuestion(again.asked.draft, again.asked, again.text); } }, [again]); // eslint-disable-line react-hooks/exhaustive-deps
  /** True while an answer is awaited. One change at a time: the one that waits keeps its box, and no other takes its place. */
  function awaiting(): boolean {
    if (executionLock.current) setMessage(L("앞선 변경의 응답을 기다리고 있습니다. 끝나면 다시 누르세요.", "Waiting for the reply to the last change. Press again once it has come."));
    return executionLock.current;
  }
  function review(draft: ControlDraft) {
    setChatOpen(false);
    if (awaiting()) return;
    const unresolved = unconfirmed.find((p) => p.draft.target === draft.target && p.draft.zoneId === draft.zoneId);
    if (unresolved) {
      setPending({ ...unresolved, uncertain: true });
      return setMessage(L("이전 요청의 반영 여부부터 확인하세요.", "First check whether the previous request was applied."));
    }
    putQuestion(draft);
  }
  /** A change proposed away from its machine, in an answer or the briefing: the machine's place opens first, so that the question is seen. */
  function reviewAt(draft: ControlDraft) {
    setReader(null);
    if (!awaiting() && draft.zoneId && !(panelShown && selectedZone === draft.zoneId)) selectZone(draft.zoneId);
    review(draft);
  }
  /** Sends the change a person has just allowed. One whose answer never came is not sent from here: recheck() looks it up. */
  function execute() {
    if (!pending || pending.uncertain || !snapshot || executionLock.current) return;
    const { draft: v, context } = pending, d = actuatorForControl(snapshot.actuators, v.target, v.zoneId);
    // The box asks the same at every reading; this is the moment of the press.
    const gate = changeGate(d, snapshot, r.connected);
    if (gate) return setMessage(gateText(gate, zoneLabel(v.zoneId ?? "")));
    if (pending.revision !== deviceRevision(d, snapshot)) {
      setPending(null);
      return setMessage(L("장치나 경보 상태가 바뀌었습니다. 변경 내용을 다시 확인하세요.", "Device or alert status changed. Review the change again."));
    }
    const sent = { ...pending, sentAt: Date.now(), dropped: false, refused: undefined };
    rememberControl(r.farmId, sent);
    void follow(sent, sendControl(sent.requestId, () => createControlProposal(r.farmId, {
      requestId: sent.requestId,
      action: v.action,
      target: v.target,
      zoneId: v.zoneId!,
      value: v.value,
      rationale: v.rationale,
      ...controlProvenance(v),
      contextAlertId: context?.alertId,
      contextAlertOccurrenceId: context?.occurrenceId,
    })));
  }
  /** The box of one change only. Another that has taken its place meanwhile is left as it is. */
  const setBox = (of: PendingControl, next: PendingControl | null) => setPending((p) => (p?.requestId === of.requestId ? next : p));
  /** Changes whose end has been said. The farm's list tells it as well, and may do so to a screen drawn a moment before. */
  const told = useRef(new Set<string>());
  /** What is said of a change where its machine is not on screen names the machine. */
  const named = (of: PendingControl, text: string) => {
    const { zone, device } = boxPlace.current, { target, zoneId } = of.draft;
    if (zone === zoneId && (!device || device === `${zoneId}:${target}`)) return text;
    const name = deviceName(target, L("설비", "Equipment")), at = zoneLabel(zoneId ?? "");
    return L(`${at} ${name}: ${text}`, `${name}, ${at}: ${text}`);
  };
  /** Waits for the answer to a change that was sent, and says it. */
  async function follow(sent: PendingControl, reply: Promise<Approval>) {
    if (executionLock.current) return;
    executionLock.current = true;
    setExecuting(true);
    setMessage("");
    try {
      const result = await reply;
      forgetControl(r.farmId, sent);
      setBox(sent, null);
      told.current.add(sent.requestId);
      setMessage(named(sent, changeSaid(result, replaying())));
    } catch (e) {
      const said = replyKind(e), no = `${L("변경하지 않았습니다", "Not changed")}. ${changeFailure(e)}`;
      if (said === "refused") {
        // A "no" to one sent before is about this sending only: how the earlier one ended is read from the records.
        const found = sent.onRecord || sent.earlier ? await lookUp({ dropped: true }, await controlRequestKey(sent.requestId), () => getApprovals(r.farmId)) : null;
        const still = refusedAgain(found?.kind);
        if (still) {
          // This sending is over, so nothing of it is left to wait for.
          const kept = { ...sent, uncertain: true, dropped: true, refused: found?.kind === "open" };
          rememberControl(r.farmId, kept);
          setBox(sent, kept);
        } else { forgetControl(r.farmId, sent); setBox(sent, null); }
        if (found?.kind === "ended") told.current.add(sent.requestId);
        setMessage(named(sent, still ?? (found?.kind === "ended" ? changeSaid(found.record, replaying()) : no)));
      } else if (said === "busy") {
        // Not taken: the question stays open, to be allowed again.
        if (!sent.onRecord) forgetControl(r.farmId, sent);
        setMessage(named(sent, sent.onRecord || sent.earlier ? changeFailure(e) : no));
      } else {
        // The line gave way at once: the request most likely never left. A late or broken answer means the farm may be at work on it.
        const unknown = { ...sent, uncertain: true, dropped: e instanceof TypeError && Date.now() - (sent.sentAt ?? 0) < 3000 };
        rememberControl(r.farmId, unknown);
        setBox(sent, unknown);
        setMessage(named(sent, changeFailure(e)));
      }
    } finally {
      executionLock.current = false;
      setExecuting(false);
    }
    await Promise.all([r.refreshRecords(), r.refreshLive()]);
  }
  /** Looks for a change without an answer in the farm's records. It never sends: what is not there goes back to being a question. */
  async function recheck() {
    if (!pending?.uncertain || executionLock.current) return;
    const asked = pending;
    executionLock.current = true;
    setExecuting(true);
    try {
      const found = await lookUp(asked, await controlRequestKey(asked.requestId), () => getApprovals(r.farmId));
      if (found.kind === "ended") {
        forgetControl(r.farmId, asked);
        setBox(asked, null);
        told.current.add(asked.requestId);
        setMessage(named(asked, changeSaid(found.record, replaying())));
        void r.refreshRecords();
      } else if (found.kind === "absent" || found.kind === "open") {
        if (found.kind === "absent") forgetControl(r.farmId, asked);
        await r.refreshLive();
        setAgain({ asked, text: lookupText(found.kind) });
      } else setMessage(named(asked, lookupText(found.kind)));
    } catch (e) { setMessage(named(asked, changeFailure(e))); }
    finally {
      executionLock.current = false;
      setExecuting(false);
    }
  }
  // A change whose answer was lost closes by itself once the farm's own list tells how it ended. It is found by its number; nothing is sent for that.
  const lookedFor = pending && !executing && !unanswered.some((p) => p.requestId === pending.requestId) ? [...unanswered, pending] : unanswered;
  useEffect(() => {
    let off = false;
    void settled(lookedFor, r.approvals, controlRequestKey).then((found) => {
      if (off || executionLock.current || !found.length) return;
      const { close, say } = endsToTell(found, pending?.requestId ?? null, told.current);
      for (const f of close) { forgetControl(r.farmId, f.asked); setBox(f.asked, null); told.current.add(f.asked.requestId); }
      if (!say.length) return;
      // Beside its own box, or where the box just was, the change needs no name.
      const plain = pending && changeSaid(say[0].record, replaying());
      if (plain && named(say[0].asked, plain) === plain) return setMessage(plain);
      const text = say.map(({ asked: { draft }, record }) => {
        const name = deviceName(draft.target, L("설비", "Equipment")), zone = zoneLabel(draft.zoneId ?? "");
        return `${L(`응답을 받지 못했던 ${zone} ${name} 변경의 결과를 기록에서 찾았습니다.`, `The change that got no reply (${name}, ${zone}) was found in the records.`)} ${changeSaid(record, replaying())}`;
      }).join(" ");
      // "Not known yet" is over; how another change just ended is not.
      const over = [changeFailure(null), lookupText("early"), lookupText("unread"), refusedAgain("open")!, refusedAgain("unread")!];
      setMessage((was) => (was && !over.some((o) => was.endsWith(o)) ? `${was} ${text}` : text));
    });
    return () => { off = true; };
  }, [r.approvals, lookedFor.map((p) => p.requestId).join(), executing]); // eslint-disable-line react-hooks/exhaustive-deps
  // The list came after all: nothing is left to say about the answer that was not in it.
  useEffect(() => { if (!r.unreadAnswer) setChatError(""); }, [r.unreadAnswer]);
  /** One question at a time: a second press in the same moment must not take the first one's place on the sheet. */
  const asking = useRef(false);
  async function ask(q: string, zoneOverride?: string | null, at?: FarmSelection) {
    if (!q.trim() || asking.current) return false;
    asking.current = true;
    setMessage("");
    setChatError("");
    // The question shows in the chat at once, before the answer arrives.
    setSending(q);
    const zone = zoneOverride === undefined ? selectedZone ?? null : zoneOverride;
    try {
      await r.ask(q, at ?? (zoneOverride === undefined ? selection : null), zone, at ? cycleAt(r.cycles, at)?.id : zoneOverride === undefined ? cycle?.id : undefined, sourceIds);
      return true;
    } catch (e) {
      setChatError(e instanceof Error ? e.message : L("답을 받지 못했습니다.", "No answer came back."));
      // Saved and only not read yet: the question does not go back into the box, where it would be sent once more.
      return !!(e as { saved?: boolean }).saved;
    } finally {
      asking.current = false;
      setSending(null);
    }
  }
  async function loadSources() {
    setSourceLoading(true);
    const result = await getKnowledge(r.farmId);
    setSources(result.data);
    if (result.error) setMessage(`${L("재배 자료 목록을 받지 못했습니다.", "The list of guides did not arrive.")} ${refusalText(result.error)}`);
    setSourceLoading(false);
  }
  // A question opens at the top. What is said inside it afterwards comes up beside the button that was pressed, so nothing moves then.
  useEffect(() => { if (message || pending) panelToTop(); }, [pending ? `${pending.requestId}:${pending.round ?? 0}` : message]); // eslint-disable-line react-hooks/exhaustive-deps
  // A device opened from an alert, cue or reading must be on screen, not below the fold.
  useEffect(() => {
    if (!deviceFocus) return;
    const id = window.setTimeout(() => panelRef.current?.querySelector<HTMLElement>("[data-focused]")?.scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" }), 60);
    return () => window.clearTimeout(id);
  }, [deviceFocus]);
  const [putAway, setPutAway] = useState("");
  useEffect(() => { if (!r.error) setPutAway(""); }, [r.error]);
  // Before the first reply nothing has failed yet: say "connecting", not "connection lost".
  const connecting = !snapshot && !r.unreached;
  // Example cameras on the plan.
  const planCameras = (demoCameras?.cameras ?? []).map((c) => {
    const feed = feeds.live?.find((f) => f.id === c.id);
    const tone = feed ? feedTone(feed) : cameraFinding(c) ? ("attention" as const) : ("ok" as const);
    // What the AI last read there: the live reading when there is one, else the example's finding and how often it held back.
    const finding = cameraFinding(c);
    const counts = cameraCounts(c);
    const head = feed ? feedHeadline(feed) : null;
    const note = head
      ? `${head.label}: ${head.text}`
      : [finding ? L(finding.finding_ko ?? finding.answer_ko ?? "", finding.finding_en ?? finding.answer_en ?? "") : "", L(`판독 ${counts.answered}건, 판단 보류 ${counts.abstained}건`, `${counts.answered} answered, ${counts.abstained} undecided`)].filter(Boolean).join(". ");
    return { id: c.id, label: L(`${cameraLabel(c)} (예시 카메라)`, `${cameraLabel(c)} (example camera)`), zoneId: c.zone_id, col: c.col, row: c.row, angle: c.angle, tone, note };
  });
  // The AI brief: every channel read together, ranked, pinned to its place.
  // Each device's request against its report: applying for a few seconds, or staying different.
  const progressSeen = useRef(new Map<string, number>());
  const progress = useMemo(() => trackProgress(snapshot?.actuators ?? [], progressSeen.current, Date.now()), [snapshot]);
  // A sensor that was in doubt within the last hour: since when its values can be believed again.
  const mended = useMemo(() => incidents(snapshot?.alerts ?? [], r.cases).filter((i) => i.kind === "sensor_health" && !i.open && i.resolvedAt && Date.now() - Date.parse(i.resolvedAt) < 3600_000), [snapshot, r.cases]);
  const mendedAt = (key: string, zoneId: string) => mended.find((i) => i.metric === key && i.zoneId === zoneId)?.resolvedAt ?? null;
  // Alerts of one fault are one incident, seen once all of them are: the same count as on the alarm desk.
  const standing = useMemo(() => openIncidents(incidents(snapshot?.alerts ?? [], r.cases)), [snapshot, r.cases]);
  // While the first replies are still coming in, the order changes with each of them: nothing is numbered for good and nothing is news.
  const readsDue = connecting || r.cyclesState === "loading" || r.recordsState === "loading" || (!feeds.list && !feeds.error);
  const gathering = readsDue || patrol.status === "idle" || patrol.status === "loading";
  const watchedOrders = useOrderWatch(r.farmId, r.layout, r.cycles, r.cyclesState === "ready", today);
  const forecastChoice = readChoice(kept.get(choiceKey(r.farmId)));
  const ranked = briefOrder(buildBrief({
    connected: r.connected || connecting,
    alerts,
    metrics: snapshot?.metrics ?? [],
    thresholds,
    actuators: snapshot?.actuators ?? [],
    pending: unconfirmed.map((p) => ({ target: p.draft.target, zoneId: p.draft.zoneId ?? null })),
    cycles: r.cycles,
    beds: r.layout?.beds ?? [],
    zoneLabel,
    cameras: demoCameras?.cameras ?? [],
    cameraEvents: feeds.live ? openCameraEvents(patrol.events).map((e) => {
      const feed = feeds.live?.find((f) => f.id === e.camera_id);
      return {
        id: e.id, checkId: e.check_id ?? "", cameraId: e.camera_id, cameraTitle: feed ? feedTitle(feed) : e.camera_id,
        zoneId: e.zone_id ?? feed?.zone_id ?? null, bedId: e.bed_id ?? feed?.bed_id ?? null,
        title: eventTitle(e), text: eventText(e), ask: e.ask ?? null, synthetic: !!e.synthetic, createdAt: e.created_at,
      };
    }) : undefined,
    quiet,
    turns: r.turns,
    acknowledged: Object.fromEntries(standing.flatMap((i) => (i.acknowledgedAt ? i.alerts.filter((a) => a.open).map((a) => [a.alertId, i.acknowledgedAt!]) : []))),
    diseaseWatch: disease,
    weather,
    outlooks: r.connected ? outlooks(snapshot, thresholds, metricPrecision) : [],
    expected: (bedId, tier) => { const c = r.cycles.find((x) => x.bed_id === bedId && x.tier === tier && x.status === "growing"), e = c && expectedKg(c, r.cycles, forecastChoice); return e ? kgRange(e.kg) : null; },
    orders: watchedOrders,
    settling: Object.keys(progress).filter((key) => progress[key].state === "settling"),
  }));
  // One job, one number, all day: in both lists, on the plan and on the wall.
  const numbers = useJobNumbers(r.farmId, today, ranked.filter(numbered).map((i) => i.id), !gathering);
  const allBrief = ranked.map((i) => (numbered(i) ? { ...i, no: numbers[i.id] } : i));
  // Both lists go by what an item stands for, not by its name alone: an alert that opens again is not done.
  const workDone = markedIds(doneToday.marks, allBrief), hiddenToday = markedIds(putAwayToday.marks, allBrief);
  // What joins a marked fault is taken into its mark, and what is mended ends one: only while the farm is heard from.
  const standsKey = allBrief.flatMap((i) => i.stands?.of ?? []).join("|"), mendedIds = r.connected ? mendedItems(snapshot?.actuators ?? []) : [];
  useEffect(() => {
    if (!r.connected) return;
    doneToday.keepUp(allBrief, mendedIds); putAwayToday.keepUp(allBrief, mendedIds);
    setDismissed((now) => { const more = joinedTo(now, allBrief.flatMap((i) => (i.stands ? [i.stands.of] : []))); if (!more.length) return now; const next = [...now, ...more]; visit.set("farmer.nudgeDismissed", JSON.stringify(next)); return next; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.connected, today, standsKey, mendedIds.join("|")]);
  // Items put away for today leave the list; the brief keeps them at its end, where one can be brought back.
  const brief = allBrief.filter((i) => !isPutAway(i, hiddenToday));
  const comingHarvest = brief.length ? null : nextHarvest(r.cycles, (id) => place(r.layout?.beds.find((b) => b.id === id)?.label ?? id));
  // The AI alert analysis for the two alerts at the top; the server caches it per alert.
  const { advice, refresh: refreshAdvice } = useAlertAdvice(r.farmId, brief.filter((i) => i.alertId).slice(0, 2).map((i) => i.alertId!));
  // Under the briefing of a phone stand the plan and the records: until every part of it has come once, it keeps the room they take.
  const partsDue = readsDue
    || brief.slice(0, 1).some((i) => i.alertId && (advice[i.alertId]?.status ?? "loading") === "loading");
  const [filled, setFilled] = useState(false);
  useEffect(() => { if (!partsDue) setFilled(true); }, [partsDue]);
  // A place opened by its address: what stands above its readings comes a moment after them. Its column waits for that, a second at most.
  const [steady, setSteady] = useState(!asked?.place);
  useEffect(() => {
    if (steady || (readsDue && r.layoutState === "loading")) return;
    const id = window.setTimeout(() => setSteady(true), readsDue ? 1000 : 0);
    return () => window.clearTimeout(id);
  }, [steady, readsDue, r.layoutState]);
  const stops = workPlan(brief, r.layout?.beds ?? [], r.layout?.zones.map((z) => z.id) ?? [], planCameras);
  const [hoverBrief, setHoverBrief] = useState<string | null>(null);
  // The row of the briefing that opened the present place (`at`: where that is), and the one just come back to.
  const leftBrief = useRef<{ mark: BriefMark; at: string | null } | null>(null);
  const [returned, setReturned] = useState<BriefMark | null>(null);
  /** What was noted at the sensor of an alert: whoever goes there next starts from it. */
  const fieldChecks = useFieldChecks(r.farmId);
  const notedOn = (item: BriefItem) => {
    const incident = item.alertId ? standing.find((i) => canCheck(i) && i.alerts.some((a) => a.open && a.alertId === item.alertId)) : undefined;
    const check = incident && fieldChecks.find((c) => c.id === checkId(incident));
    return check && doneCount(check) ? checkLine(check) : null;
  };
  // What is announced goes by the occurrence, not by the item: the same alert opening again is news again.
  const topOne = brief[0], topIncident = topOne?.alertId ? standing.find((i) => i.alerts.some((a) => a.alertId === topOne.alertId)) : undefined;
  const news = !topOne ? null : topIncident ? firstAlert(topIncident).occurrenceId : `${topOne.id}@${topOne.since ?? ""}`;
  // Every urgent alert nobody has seen is told, not only the one at the top: another may have stood there for days.
  const urgent = calling(standing), urgentKey = [...urgent, ...(topIncident ? [topIncident] : [])].flatMap(occurrences).join("|");
  /** An incident under the briefing's name for it. */
  const calledItem = (i: Incident) => allBrief.find((b) => b.alertId && i.alerts.some((a) => a.open && a.alertId === b.alertId));
  const calledName = (i: Incident) => { const item = calledItem(i), zone = i.zoneId ? zoneLabel(i.zoneId) : ""; return item ? placedWhat(item, zoneLabel) : L(`${zone} ${incidentName(i)}`.trim(), zone ? `${zone}: ${incidentName(i)}` : incidentName(i)); };
  useEffect(() => {
    // While the tab is hidden: one browser notification for what is new, if the farmer turned them on.
    const top = brief[0], key = "farmer.notified";
    if (!notify || gathering || notifySupport() !== "granted") return;
    const told = readTold(kept.get(key)), fresh = untold(urgent, told);
    const newTop = !!top && !!news && !told.includes(news) && !(topIncident && !untold([topIncident], told).length);
    // Seen on the screen, it is not told again once the tab is hidden; nor when a rule that joined it is all that is left.
    const now = [...[...urgent, ...(topIncident ? [topIncident] : [])].flatMap(occurrences), ...(news ? [news] : [])];
    if (now.some((id) => !told.includes(id))) kept.set(key, JSON.stringify(addTold(told, now)));
    if ((!fresh.length && !newTop) || !document.hidden) return;
    if (fresh.length) {
      const todo = fresh.length === 1 ? calledItem(fresh[0])?.todo : null;
      // Under a name of its own, so the browser shows it anew instead of changing the last one in silence.
      void showNotification(L(`우리 농장: ${urgentTitle(fresh.length)}`, `Our farm: ${urgentTitle(fresh.length).toLowerCase()}`), urgentNames(fresh.map(calledName)) + (todo ? `. ${todo}` : ""), `farmer-urgent-${occurrences(fresh[0])[0]}`);
    } else if (top) void showNotification(L("우리 농장: 먼저 볼 곳", "Our farm: look here first"), `${placedWhat(top, zoneLabel)}. ${top.todo}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notify, gathering, news, urgentKey]);
  const readAt = snapshot ? shortStamp(latestObservedAt(snapshot.metrics)) : "";
  // The one line under the briefing's name: what it was made from and when, or why there is nothing yet.
  const watched = snapshot
    ? [
        r.connected ? L(`${readAt} 기준`, `As of ${readAt}`) : L(`수신 끊김, ${readAt} 값`, `Disconnected, values from ${readAt}`),
        L(`센서 ${snapshot.metrics.length}개`, `${snapshot.metrics.length} sensors`), L(`설비 ${machineCount(snapshot.actuators)}대`, `${machineCount(snapshot.actuators)} devices`),
        ...(demoCameras ? [L(`예시 카메라 ${demoCameras.cameras.length}대`, `${demoCameras.cameras.length} example cameras`)] : []),
      ].join(", ")
    : connecting ? L("농장 값을 받는 중", "Receiving the farm's values") : L("농장 값을 받지 못했습니다", "No farm data received");
  // Work comes from the crops and the cameras too: a list that did not come leaves it short, and says so.
  const briefLacks = connecting ? "" : [unreadList(records, (["crops", "camera"] as const).filter((k) => records[k] === "failed")), feedsLost && L("카메라 상태 받지 못함", "camera status not received")].filter(Boolean).join(", ");
  const onMain = view === "map" && stage === "overview";
  // The bar: each section with what waits there, and the line's state with the time of the last reading.
  const deviceFlags = r.layout ? planZones({ layout: r.layout, snapshot, connected: r.connected, progress }).reduce((n, z) => n + z.devices.filter((d) => d.tone === "attention").length, 0) : 0;
  const navItems = sections({ devices: deviceFlags, cameras: patrolOpen, quiet, alerts: standing.filter((i) => !i.acknowledged).length });
  // The most serious open incident speaks for the alert button; the day's list may put something else first.
  const worst = [...standing].sort((a, b) => Number(b.severity === "critical") - Number(a.severity === "critical"))[0];
  const lastAt = snapshot ? latestObservedAt(snapshot.metrics) : null;
  const liveText = linkWord(r.connected, connecting);
  // The public demo plays a recording back, and its bar never calls that live.
  const replay = typeof window === "undefined" ? undefined : window.__smartfarmReplay;
  const live = {
    state: r.connected && !replay ? "ok" as const : connecting || r.connected ? "wait" as const : "down" as const,
    text: replay && r.connected ? L("기록 재생", "Replay") : liveText,
    time: snapshot ? shortStamp(lastAt) : null,
    title: !snapshot ? liveText : replay
      ? L(`${stamp(replay.capturedAt)}에 기록한 데이터를 지금 시각에 맞춰 재생합니다`, `Plays back data recorded ${stamp(replay.capturedAt)}, moved to the present time`)
      : L(`${stamp(lastAt)} 기준. 누르면 다시 받습니다`, `As of ${stamp(lastAt)}. Press to refresh`),
  };
  const [finderOpen, setFinderOpen] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  // Single-key shortcuts can be turned off on this device: a letter pressed by accident then does nothing.
  const keysOn = () => kept.get("farmer.shortcuts") !== "off";
  // The first screen's drawing: what is on it, and whether it is the plan or the model.
  const [layers, setLayers] = useState<PlanLayers>({ crops: true, devices: true, cameras: true, route: false });
  /** Today's work is walked, so its order is drawn while it is open. The switch over the plan shows that, and can still change it. */
  const openBriefTab = (tab: typeof briefTab) => {
    if ((tab === "work") !== (briefTab === "work")) setLayers((now) => ({ ...now, route: tab === "work" }));
    setBriefTab(tab);
  };
  // Pins follow the open tab: the first places to look at, or every stop of today's work. Its line has its stops under any tab.
  const pins = connecting ? [] : planPins({ top: brief.slice(0, 3), stops, done: workDone, tab: briefTab === "work", route: layers.route });
  const wholeModel = view === "map" && params.v === "3d";
  const [alarmsOpen, setAlarmsOpen] = useState(false);
  // Away from the main page, the AI speaks up once per item it thinks was missed.
  const [nudgeReady, setNudgeReady] = useState("");
  // Entered from the first page to see one case: no bubble covers that case while it is on screen.
  const onStartCase = !!start && (
    start.kind === "bed" ? view === "map" && stage === "bed" && selection?.bedId === start.bedId
    : start.kind === "device" ? view === "map" && stage === "device" && deviceStage === start.key
    : start.kind === "zone" ? view === "map" && stage === "zone" && zoneFocus === start.zoneId
    : start.kind === "camera" ? view === "camera"
    : start.kind === "library" ? view === "library"
    : false);
  // An item already shown in the open panel ("AI 판단") is not said again in a bubble.
  // Only an urgent item elsewhere interrupts work on a bed, zone or device: a check in another
  // zone waits on the main page. The camera page keeps its frames and buttons clear, and
  // management pages (settings, library, report) are left alone.
  const bubbles = !onMain && !onStartCase && !narrow && view === "map" && !reader;
  const alerted = useUrgentAlerts({ standing, ready: !!snapshot && r.recordsState !== "loading", shown: onMain || onStartCase || bubbles || view === "wall", seeing: alarmsOpen, home: onMain, nameOf: calledName });
  // Closed for this occurrence. A list kept by an older version holds the names of the items.
  const closed = (i: BriefItem) => [i.id, ...(i.stands?.of ?? [])].some((id) => dismissed.includes(id));
  const nudgeItem = bubbles ? brief.find((i) => i.tone === "danger" && !i.acknowledgedAt && !closed(i) && !(!!i.anchor && i.anchor.zoneId === selectedZone) && !standing.some((s) => alerted.noticed(s) && calledItem(s)?.id === i.id)) ?? null : null;
  const nudgeKey = nudgeItem ? nudgeItem.stands?.of[0] ?? nudgeItem.id : "";
  useEffect(() => {
    if (!nudgeKey) return;
    const id = window.setTimeout(() => setNudgeReady(nudgeKey), 2500);
    return () => window.clearTimeout(id);
  }, [nudgeKey, dismissed]);
  const nudge = nudgeItem && nudgeReady === nudgeKey ? nudgeItem : null;
  function dismissNudge() {
    if (!nudgeItem) return;
    const next = [...dismissed, ...(nudgeItem.stands?.of ?? [nudgeItem.id])];
    setDismissed(next);
    visit.set("farmer.nudgeDismissed", JSON.stringify(next));
  }
  function startTour() { goMain(); setTourOpen(true); }
  /** Leaves the chosen place: the next section is about the whole house. */
  function clearPlace() {
    setSelection(null); setZoneFocus(null); setDeviceStage(null); setTask(null); setPhoneStage(false); setTierZoom(false); setReader(null); setMessage("");
  }
  /** The first screen, with the advisor left as it is. */
  function showPlan() {
    // Straight back from what a row of the briefing opened, or by the browser's Back: the briefing as it was left.
    const mark = readMark(history.state) ?? leftBrief.current?.mark ?? null;
    leftBrief.current = null;
    if (mark) openBriefTab(mark.tab);
    setReturned(mark);
    clearPlace(); setParams({}); setView("map");
  }
  function goMain() { showPlan(); setChatOpen(false); }
  /** One step back: a question about to be sent, a device's controls, a bed to its zone, a zone to the farm. */
  function stepBack() {
    if (pending) {
      const seen = panelShown && pending.draft.zoneId === selectedZone;
      // Put away, a change without an answer stays in the list of those. One that is not on screen does not use up the step.
      if (!executing) setPending(null);
      if (seen) return;
    }
    if (view === "equipment" && deviceStage) { clearPlace(); return; }
    if (view === "report") { leaveReport(); return; }
    if (view === "research") { openSection("settings"); return; }
    if (view !== "map" || stage === "overview") return;
    if (stage === "zone") showPlan(); else if (selectedZone) selectZone(selectedZone);
  }
  /** A section of the console, opened from the bar, the search or an address. */
  function openSection(next: ConsoleView, nextParams: Record<string, string> = {}) {
    if (next === "map") { goMain(); return; }
    clearPlace();
    if (narrow) setChatOpen(false);
    setLibraryFocus(null);
    setCameraFocus(null);
    setParams(nextParams);
    setView(next);
    if (narrow) window.scrollTo(0, 0);
  }
  function leaveReport() { const back = reportBack(params); openSection(back.view, back.params); }
  /** A bed opens on its lowest planted tier, so a bed planted only on tier 4 opens there. */
  function openBed(bedId: string) {
    const tier = selection?.bedId === bedId ? selection.tier : bedAt(bedId)?.tier;
    if (tier !== undefined) choose({ bedId, tier });
  }
  /** An event opens the record it came from. */
  function openEvent(row: LogRow) {
    openSection("log", { k: row.kind, id: row.id });
  }
  /** What an address names, put on screen. Used on entry and by the browser's back and forward. */
  function applyRoute(route: ConsoleRoute) {
    const { t, ...asks } = route.params, at = route.place, elsewhere = L("주소에 적힌 구역, 베드, 설비를 이 농장에서 찾지 못했습니다.", "The zone, bed or device in the address is not in this farm.");
    // The tab it was left on; without one, the tab its kind of place opens on.
    const tabOf = (own: PanelTab, other: readonly PanelTab[]) => other.find((id) => id === t) ?? own;
    if (route.view !== "map") {
      openSection(route.view, asks);
      if (route.view === "camera" && asks.c) setCameraFocus(asks.c);
      if (at?.kind === "device" && r.layout?.devices.some((d) => d.key === at.key)) { pickDevice(at.key); open(tabOf("devices", ["state", "records"])); }
      else if (at) setMessage(elsewhere);
      return;
    }
    if (at?.kind === "zone" && r.layout?.zones.some((z) => z.id === at.zoneId)) { selectZone(at.zoneId); open(tabOf("state", ["devices", "crop", "records"])); }
    else if (at?.kind === "bed" && bedAt(at.bedId)) {
      choose(r.layout?.beds.some((b) => b.id === at.bedId && b.tiers.some((s) => s.tier === at.tier)) ? { bedId: at.bedId, tier: at.tier } : bedAt(at.bedId)!);
      open(tabOf("state", ["devices", "crop", "records"]));
    }
    else if (at?.kind === "device" && r.layout?.devices.some((d) => d.key === at.key)) { chooseDevice(at.key.slice(0, at.key.indexOf(":")), at.key); open(tabOf("devices", ["state", "records"])); }
    else { goMain(); setParams(asks); if (at) setMessage(elsewhere); }
  }
  /** A device's controls beside the equipment section, without leaving it. */
  function pickDevice(key: string) {
    const zoneId = r.layout?.devices.find((d) => d.key === key)?.zone_id ?? key.slice(0, key.indexOf(":"));
    setSelection(null); setZoneFocus(zoneId); setDeviceStage(key); setDeviceFocus(`${key}#${Date.now()}`); setMessage("");
    setTask("devices");
    setVisited((v) => (v.includes("devices") ? v : [...v, "devices"]));
  }
  /** The library, opened at a page (and a sentence on it) when one is named. */
  function openLibrary(documentId?: string | null, quote?: string | null) {
    setReader(null); if (!wide) setChatOpen(false); setLibraryFocus(documentId ? { documentId, quote: quote ?? null } : null); setParams({}); setView("library");
  }
  /** From the library to the reading a guide sentence is about: the zone where it needs a look, else the first. */
  function openReadingFromLibrary(metricKey: string) {
    const rows = (snapshot?.metrics ?? []).filter((m) => m.key === metricKey && m.zoneId);
    const row = rows.find((m) => m.status !== "normal") ?? rows[0];
    if (row?.zoneId) openReadingAt(metricKey, row.zoneId);
  }
  /** One reading's row in its zone's panel, unfolded. */
  function openReadingAt(metricKey: string, zoneId: string) {
    selectZone(zoneId);
    const rowKey = `${metricKey}:${zoneId}`;
    setReadingsOpen(true);
    setExpandedReading(rowKey);
    requestAnimationFrame(() => document.getElementById(`fm-reading-${rowKey}`)?.scrollIntoView({ block: "center" }));
  }
  /** From the library to an answer that cited a guide: the place it was asked about, with the chat open. */
  function openAnswerFromLibrary(t: { queryContext?: { bedId?: string | null; zoneScopeMode?: string; selectedZoneIds?: string[] } | null; responseId?: string | null }) {
    const context = t.queryContext;
    setFocusAnswer(t.responseId ?? null);
    const at = context?.bedId ? bedAt(context.bedId) : null;
    if (at) choose(at);
    else if (context?.zoneScopeMode === "focused" && context.selectedZoneIds?.[0]) selectZone(context.selectedZoneIds[0]);
    else goMain();
    requestAnimationFrame(() => open("advisor"));
  }
  function toggleNotify(next: boolean) {
    const apply = (on: boolean) => {
      setNotify(on);
      kept.set("farmer.notify", String(on));
      setNotifyState(notifySupport());
      // One notice right away shows that this device receives them. Where none can be shown (Android without a service worker) the switch goes back and says so.
      if (on) void showNotification(L("우리 농장 알림", "Farm notifications"), L("이 기기에서 긴급 경보가 새로 열리거나 '먼저 볼 곳' 1순위가 바뀌면 알립니다.", "This device will be told of a new urgent alert and of a new top item."), "farmer-notify-on")
        .then((shown) => { if (!shown) { setNotify(false); kept.set("farmer.notify", "false"); setNotifyState("unsupported"); } });
    };
    if (!next) apply(false);
    else if (notifySupport() === "granted") apply(true);
    else if (notifySupport() === "default") void Notification.requestPermission().then((p) => apply(p === "granted")).catch(() => apply(false));
    else apply(false);
  }
  function togglePrivateRemote(next: boolean) {
    void setAiPrivacy(r.farmId, next).then((p) => setPrivateRemote(p.allow_private_remote)).catch((err) => setMessage(refusalText(err)));
  }
  function selectZone(zoneId: string) {
    setSelection(null); setDeviceStage(null); setZoneFocus(zoneId); leaveSection(); setMessage(""); open("state");
  }
  /** A bed with its first planted tier (or its lowest), for questions and harvest work. */
  function bedAt(bedId: string): FarmSelection | null {
    const target = r.layout?.beds.find((b) => b.id === bedId);
    if (!target) return null;
    const planted = r.cycles.filter((c) => c.bed_id === bedId && c.status === "growing").map((c) => c.tier).sort((a, b) => a - b)[0];
    return { bedId, tier: planted ?? target.tiers[0]?.tier ?? 1 };
  }
  // Entered from the first page with a place in mind: open it once the layout is here.
  const startApplied = useRef(false);
  useEffect(() => {
    if (!start || startApplied.current || !r.layout) return;
    startApplied.current = true;
    if (start.kind === "bed") {
      const known = start.tier && r.layout.beds.some((b) => b.id === start.bedId && b.tiers.some((t) => t.tier === start.tier));
      const at = known ? { bedId: start.bedId, tier: start.tier! } : bedAt(start.bedId);
      if (at) choose(at);
      if (start.tab && start.tab !== "state") { const tab = start.tab; requestAnimationFrame(() => open(tab)); }
      if (start.chat) requestAnimationFrame(() => open("advisor"));
    } else if (start.kind === "device") {
      chooseDevice(start.zoneId, start.key);
      if (start.tab === "state") requestAnimationFrame(() => open("state"));
    } else if (start.kind === "zone") {
      selectZone(start.zoneId);
      if (start.chat) requestAnimationFrame(() => open("advisor"));
    } else if (start.kind === "chat") open("advisor");
    else if (start.kind === "camera") {
      openSection("camera");
      if (start.focus) setCameraFocus(start.focus);
    }
    else if (start.kind === "library") openSection("library");
    // One step from the first page to that place, so "back" returns to the first page.
    settle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start, r.layout]);
  // The address follows the screen, so any screen can be shared, reloaded and walked back to.
  const routePlace: ConsolePlace | null = view === "map"
    ? stage === "device" ? { kind: "device", key: deviceStage! }
      : stage === "bed" && selection ? { kind: "bed", bedId: selection.bedId, tier: selection.tier }
      : stage === "zone" && selectedZone && !selection ? { kind: "zone", zoneId: selectedZone }
      : null
    : view === "equipment" && deviceStage ? { kind: "device", key: deviceStage } : null;
  // An open place keeps its tab in the address, where it is not the one it opens on: "back" from the log returns to the records it was left at.
  const address = formatRoute({ view, place: routePlace, params: routePlace && tab !== (routePlace.kind === "device" ? "devices" : "state") ? { ...params, t: tab } : params });
  const addressReady = useRef(false);
  const lastAddress = useRef("");
  // An address that names a bed or a screen the farm does not have ends on the nearest one it has. The
  // address bar then says where that is, in the same step of the history, so "back" never lands on it again.
  const landing = useRef(false);
  const [landings, setLandings] = useState(0);
  function settle() { landing.current = true; setLandings((n) => n + 1); }
  function land(route: ConsoleRoute) { applyRoute(route); settle(); sayLost(); }
  /** The overview stands in for a screen the console does not have, and says so. */
  function sayLost() { if (isLostHash(lastAddress.current)) setMessage(L("주소에 적힌 화면을 찾지 못해 현황을 열었습니다.", "The screen in the address was not found, so the overview is open.")); }
  const [opened] = useState(address);
  useLayoutEffect(() => {
    if (addressReady.current || (asked?.place && !r.layout)) return;
    lastAddress.current = window.location.hash;
    addressReady.current = true;
    // Whoever went somewhere else while the layout was on its way stays there.
    if (asked?.place && address === opened) land(asked);
    else { settle(); sayLost(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.layout]);
  useEffect(() => {
    // The step a landing makes is written below, once its screen is on.
    if (!addressReady.current || landing.current || lastAddress.current === address) return;
    // A new section or place is a step back can undo; a filter or another tier of the same bed is not.
    // How a section is drawn ("v": racks or schedule, one camera or all) counts as another screen.
    const step = (a: string) => `${a.split("?")[0].replace(/^(#dashboard\/bed\/[^/]+)\/.*$/, "$1")}|${/[?&]v=([^&]*)/.exec(a)?.[1] ?? ""}`;
    const sameStep = step(lastAddress.current || address) === step(address);
    lastAddress.current = address;
    history[sameStep ? "replaceState" : "pushState"](null, "", address);
  }, [address]);
  useEffect(() => {
    if (!landings || !landing.current) return;
    landing.current = false;
    if (lastAddress.current === address) return;
    lastAddress.current = address;
    history.replaceState(null, "", address);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landings]);
  const landLatest = useRef(land);
  landLatest.current = land;
  useEffect(() => {
    const onPop = () => {
      const route = parseRoute(window.location.hash);
      if (!route || window.location.hash === lastAddress.current) return;
      lastAddress.current = window.location.hash;
      landLatest.current(route);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  /** A row of the briefing opens its place. What it opened beside the overview, or nothing, leaves no mark. */
  function leaveBrief(id: string, to: () => void) {
    const mark = markBrief(id, briefTab);
    leftBrief.current = { mark, at: null };
    keepMark(mark);
    to();
    window.setTimeout(() => { if (briefShown()) { leftBrief.current = null; keepMark(null); } }, 0);
  }
  /** The primary button of a brief item: go where the problem is, with the right tool open. */
  function runBrief(item: BriefItem) {
    const a = item.anchor, incident = item.alertId ? standing.find((i) => calledItem(i)?.id === item.id) : null;
    if (incident) alerted.close(incident);
    switch (item.go) {
      case "reconnect": void r.refresh(); return;
      case "ask": askBrief(item); return;
      case "order": openSection("business", { v: "orders" }); return;
      case "sensor":
      case "device":
        if (item.ref === "outlook" && a) { go.reading(item.id.split(":")[2], a.zoneId); return; }
        if (a?.kind === "device") chooseDevice(a.zoneId, a.deviceKey);
        else if (a) selectZone(a.zoneId);
        return;
      case "zone": if (a) selectZone(a.zoneId); return;
      case "harvest": {
        if (a?.kind !== "bed") return;
        // The tier the item is about: the bed's most pressing harvest, not its lowest planted tier.
        const due = r.cycles.filter((c) => c.bed_id === a.bedId && c.status === "growing" && c.planned_harvest_from).sort((x, y) => byHarvest(harvestState(x), harvestState(y)))[0];
        const at = due ? { bedId: a.bedId, tier: due.tier } : bedAt(a.bedId);
        if (at) { choose(at); open("crop"); }
        return;
      }
      case "camera":
        go.camera(a?.kind === "camera" ? a.cameraId : null);
        return;
      case "advice": {
        const at = a?.kind === "bed" ? bedAt(a.bedId) : null;
        if (at) choose(at); else if (a) selectZone(a.zoneId);
        open("advisor");
        return;
      }
      case "pending": {
        if (a) selectZone(a.zoneId);
        open("records");
        const asked = unconfirmed.find((p) => pendingItemId(p) === item.id) ?? unconfirmed[0];
        if (asked && !awaiting()) setPending({ ...asked, uncertain: true });
        return;
      }
    }
  }
  /** "AI에게 묻기": the item's question, asked about the place it concerns. */
  function askBrief(item: BriefItem) {
    if (item.ask) void openChatWith(item.ask, item.askAt?.zoneId ?? null, item.askAt?.bedId);
  }
  /** The same "seen" mark from the alert desk, where a failure is shown beside the alert. */
  async function acknowledgeAlert(alert: Alert) {
    const c = r.cases.find((x) => x.alertId === alert.id && x.status !== "resolved");
    if (!c) throw new Error(L("이 경보의 처리 기록을 찾지 못했습니다. 잠시 후 다시 시도하세요.", "No handling record for this alert yet. Try again shortly."));
    await acknowledgeOperationCase(r.farmId, c.incidentId);
    await r.refreshRecords();
  }
  /** "확인함": the alert's case is marked seen on the server; it stays until values recover. What went wrong is said beside the button. */
  async function ackBrief(item: BriefItem): Promise<string> {
    const incident = standing.find((i) => i.alerts.some((a) => a.open && a.alertId === item.alertId));
    const unseen = (incident?.alerts ?? []).flatMap((a) => (a.open && !a.acknowledged && a.case ? [a.case.incidentId] : []));
    if (!unseen.length || !item.alertId) return L("이 경보의 처리 기록을 찾지 못했습니다. 잠시 후 다시 시도하세요.", "No handling record for this alert yet. Try again shortly.");
    setAcking((a) => [...a, item.alertId!]);
    try { for (const id of unseen) await acknowledgeOperationCase(r.farmId, id); await r.refreshRecords(); return ""; }
    catch (e) { return `${L("확인을 남기지 못했습니다.", "Could not mark it as seen.")} ${refusalText(e)}`; }
    finally { setAcking((a) => a.filter((x) => x !== item.alertId)); }
  }
  function hideBrief(item: BriefItem) { putAwayToday.put(item); }
  /** A question pressed elsewhere while an answer was being written. It waits in the box, and goes from there to the place it is about. */
  const waiting = useRef<{ written: string; question: string; zoneId: string | null; bedId?: string | null } | null>(null);
  /** The short name of a question put forward, in the reader's language: the questions themselves are Korean. */
  const questionLabel = (q: string) => suggestions.find((s) => s.question === q)?.label ?? (lang !== "ko" ? brief.find((i) => i.ask === q)?.what : undefined) ?? q;
  async function openChatWith(q: string, zoneId: string | null, bedId?: string | null): Promise<boolean> {
    if (r.busy) {
      // The place stays too: moving it would take the sheet of the question that is out.
      const written = (lang === "ko" ? q : questionLabel(q)).trim();
      waiting.current = { written, question: q, zoneId, bedId };
      setQuestion((now) => (now.trim() && now.trim() !== written ? `${now}\n${written}` : written));
      open("advisor");
      return false;
    }
    const at = bedId ? bedAt(bedId) : null;
    if (at) { choose(at); open("advisor"); return ask(q, zoneId, at); }
    // The answer shows for the place it is about, so move the context there first.
    if (zoneId && bed?.zone_id !== zoneId) { setSelection(null); setZoneFocus(zoneId); }
    open("advisor");
    return ask(q, zoneId);
  }
  /** From the box. The question that waited there goes where it was meant to. */
  function sendQuestion(q: string) {
    const held = waiting.current;
    waiting.current = null;
    return held?.written === q ? openChatWith(held.question, held.zoneId, held.bedId) : ask(q);
  }
  // What the stage draws for the chosen place, from readings, alerts and device reports only.
  const cues = snapshot && selectedZone
    ? stageCues({ metrics: snapshot.metrics, thresholds, alerts: snapshot.alerts, actuators: snapshot.actuators, zoneId: selectedZone, connected: r.connected })
    : null;
  const sensorSuspect = (zoneId?: string | null) =>
    alerts.some((a) => a.kind === "sensor_health" && a.zoneId === zoneId) ||
    (snapshot?.metrics ?? []).some((m) => m.zoneId === zoneId && m.key === "air_temperature_c" && !!m.quality && m.quality !== "good");
  /** A device's state in one phrase; the temperature sensor reports its reading, not "on"/"completed". */
  const deviceStateText = (d: Actuator) =>
    d.target === "air_temperature_sensor_reset"
      ? !r.connected ? L("수신 끊김", "Disconnected") : sensorSuspect(d.zoneId) ? L("센서 확인", "Check sensor") : machineText(d.health, L("수신 중", "Receiving"))
      : machineText(d.health, capital(deviceWords(d)));
  const stageDevice = deviceStage ? snapshot?.actuators.find((d) => `${d.zoneId}:${d.target ?? d.key}` === deviceStage) ?? null : null;
  const stageDeviceSpec: DeviceSpec | null = stageDevice ? deviceSpec(stageDevice, !!cues?.sensor && cues.sensor !== "ok", progress[stageDevice.key]?.state, snapshot?.metrics) : null;
  // Where a machine's work goes, under its 3D model: "근권에 찬 양액: B구역 베드 9개".
  const stageReach = stageDevice ? deviceReach(stageDevice.target) : null;
  const stageBeds = stageDevice ? r.layout?.devices.find((x) => x.key === stageDevice.key)?.affected_bed_ids.length ?? 0 : 0;
  const recentApproval = r.approvals
    .filter((a) => (!selectedZone || a.zoneId === selectedZone) && a.createdAtIso && Date.now() - Date.parse(a.createdAtIso) < 30 * 60 * 1000)
    .sort((a, b) => Date.parse(b.createdAtIso!) - Date.parse(a.createdAtIso!))[0];
  // The question about the whole farm's harvest of the part this tier grows, as the forecast of the crop screen asks it.
  const askForecast = (c: CropCycle) => {
    const part = partKey(c.harvest_part), rows = r.layout ? forecastRows(cropRows(r.layout, r.cycles, Date.now()).filter((x) => partKey(x.part) === part), r.cycles, { choice: forecastChoice }) : [], first = rows.find((x) => x.weight);
    return first ? forecastQuestion(part, farm.crop, rows, first.weight) : null;
  };
  const suggestions = suggestedQuestions({
    crop: farm.crop,
    alerts: zoneAlerts,
    recentControl: recentApproval ? { device: recentApproval.device, value: recentApproval.requestedValue } : null,
    harvestInDays: daysUntil(cycle?.planned_harvest_from),
    forecast: cycle ? askForecast(cycle) : null,
  });
  // Beds in walking order (row by row) for "이전 · 다음".
  const orderedBeds = [...(r.layout?.beds ?? [])].sort((a, b) => a.position.z - b.position.z || a.position.x - b.position.x);
  const bedIndex = bed ? orderedBeds.findIndex((b) => b.id === bed.id) : -1;
  const prevBed = bedIndex > 0 ? orderedBeds[bedIndex - 1] : null;
  const nextBed = bedIndex >= 0 && bedIndex < orderedBeds.length - 1 ? orderedBeds[bedIndex + 1] : null;
  function openCue(cue: Cue) {
    if (cue.deviceKey) { setDeviceFocus(`${cue.deviceKey}#${Date.now()}`); open("devices"); return; }
    if (cue.metricKey) {
      const rowKey = `${cue.metricKey}:${selectedZone}`;
      setReadingsOpen(true);
      setExpandedReading(rowKey);
      open("state");
      requestAnimationFrame(() => document.getElementById(`fm-reading-${rowKey}`)?.scrollIntoView({ block: "nearest" }));
      return;
    }
    open(cue.part === "device" ? "devices" : "state");
  }
  // A rechecked answer in the handover names the place it was asked about.
  const turnPlace = (t: { queryContext?: { bedId?: string | null; zoneScopeMode?: string; selectedZoneIds?: string[] } | null }) => {
    const bedLabel = t.queryContext?.bedId ? r.layout?.beds.find((b) => b.id === t.queryContext!.bedId)?.label : null;
    if (bedLabel) return place(bedLabel);
    const zone = t.queryContext?.zoneScopeMode === "focused" ? t.queryContext.selectedZoneIds?.[0] : null;
    return zone ? zoneLabel(zone) : null;
  };
  const eventRows = logRows({ alerts: snapshot?.alerts ?? [], approvals: r.approvals, turns: r.turns, patrol: patrol.events, cases: r.cases, cycles: r.cycles }, zoneLabel, turnPlace, (q) => suggestions.find((s) => s.question === q)?.label ?? questionName(q));
  // What every section of the console receives, and where each may send the reader.
  const go: ConsoleGo = {
    section: openSection,
    zone: selectZone,
    // An empty tier opens where a crop is registered.
    bed: (bedId, tier) => {
      if (tier === undefined) { openBed(bedId); return; }
      choose({ bedId, tier });
      if (r.cyclesState === "ready" && !cycleAt(r.cycles, { bedId, tier })) open("crop");
    },
    device: (key) => chooseDevice(key.slice(0, key.indexOf(":")), key),
    harvest: (bedId, tier) => { choose({ bedId, tier }); open("crop"); },
    controls: (key) => { if (view !== "equipment") openSection("equipment"); pickDevice(key); },
    reading: openReadingAt,
    camera: (id) => { openSection("camera", id ? { c: id } : {}); setCameraFocus(id ?? null); },
    ask: (question, at) => openChatWith(question, at?.zoneId ?? null, at?.bedId ?? null),
    answer: openAnswerFromLibrary,
    library: openLibrary,
    report: () => openSection("report", view === "log" ? { ...params, from: "log" } : {}),
  };
  // The readings name their own zones, so the table, the alerts, the trends and the log do without the layout.
  const zonesOnly = useMemo<FarmLayout | null>(() => (r.layout || !snapshot ? null : {
    farm_id: r.farmId, version: "", beds: [], cameras: [], devices: [],
    zones: [...new Set(snapshot.metrics.flatMap((m) => m.zoneId ?? []))].sort().map((id) => ({ id, label: id.replace(/^zone-([a-z])$/, (_, letter: string) => `${letter.toUpperCase()}구역`), bed_ids: [] })),
  }), [r.layout, r.farmId, snapshot]);
  const ground = r.layout ?? zonesOnly;
  const screenOf = (layout: FarmLayout): ConsoleScreenProps => ({
    farmId: r.farmId, layout, snapshot, connected: r.connected, thresholds, connecting, cycles: r.cycles, cyclesState: r.cyclesState, records, trendsState: r.trendsState, refresh: r.refresh, plantScales,
    approvals: r.approvals, cases: r.cases, turns: r.turns, cameraRecords: patrol.events, feeds: feeds.live, audit: r.audit, brief, openBrief: runBrief, progress, events: eventRows,
    selectedDevice: deviceStage, narrow, zoneLabel: (id) => zoneLabel(id ?? null), params, setParams, go,
  });
  const screen = ground && screenOf(ground);
  // Before the farm has answered, the search box still opens the screens and the commands.
  const findable = screen ?? screenOf({ farm_id: r.farmId, version: "", beds: [], zones: [], cameras: [], devices: [] });
  const sinceIso = new Date(Date.now() - handoverHours * 3600 * 1000).toISOString();
  const since = sinceSummary({ alerts: snapshot?.alerts ?? [], approvals: r.approvals, turns: r.turns, patrol: patrol.events }, sinceIso, zoneLabel, 200, turnPlace);
  const remainingWork = stops.filter((s) => !workDone.includes(s.id)).length;
  // The first screen's right-hand column: the same frame as the bed and device panels.
  const briefPanel = onMain && (
    <aside className={`con-panel fm-brief-panel ${filled ? "" : "is-filling"}`} aria-label={L("AI 브리핑", "AI brief")}>
      <header className="con-brief-head">
        <h2>{L("AI 브리핑", "AI brief")}</h2>
        {watched && <p>{watched}</p>}
        {briefLacks && <p role="status">{L(`${briefLacks}, 관련 작업은 빠져 있습니다.`, `${capital(briefLacks)}, so their work is not listed.`)}</p>}
      </header>
      <PanelTabs
        label={L("AI 브리핑 보기", "AI brief views")}
        tabs={[
          { id: "brief", text: L("먼저 볼 곳", "Look first") },
          { id: "work", text: L("오늘 작업", "Today"), count: connecting ? 0 : remainingWork },
          { id: "handover", text: L("인수인계", "Handover") },
        ]}
        tab={briefTab}
        idOf={(id) => `brief-tab-${id}`}
        controls={() => "brief-body"}
        onTab={openBriefTab}
      />
      <div className="con-brief-body" id="brief-body" role="tabpanel" tabIndex={-1} aria-labelledby={`brief-tab-${briefTab}`}>
        {briefTab === "brief" && (
          <AiBrief
            headless
            loading={connecting}
            items={brief}
            advice={advice}
            active={hoverBrief}
            watched=""
            onHover={setHoverBrief}
            onGo={(item) => leaveBrief(item.id, () => runBrief(item))}
            onAsk={(item) => leaveBrief(item.id, () => askBrief(item))}
            onDraft={(draft, item) => leaveBrief(item.id, () => reviewAt(draft))}
            noted={notedOn}
            back={returned?.id}
            zoneLabel={zoneLabel}
            onAck={ackBrief}
            onHide={hideBrief}
            hiddenItems={allBrief.filter((i) => isPutAway(i, hiddenToday))}
            onRestore={(id) => { const item = allBrief.find((i) => i.id === id); if (item) putAwayToday.take(item); }}
            next={comingHarvest && { text: comingHarvest.text, onOpen: () => openSection("crops", { v: "schedule" }) }}
            onRefresh={refreshAdvice}
            acking={acking}
            onOpenSources={setReader}
          />
        )}
        {briefTab === "work" && (
          <WorkPlanList saved={doneToday.saved} unread={briefLacks} closed={cameraWorkDone(patrol.events, Date.parse(`${today}T00:00:00+09:00`), Date.now()).map((e) => ({ id: e.id, text: placeAndTitle(e.zone_id ? place(zoneLabel(e.zone_id)) : "", recordTitle(e), L(" ", ": ")).trim(), state: outcomeWord(e.outcome), example: !!e.synthetic }))} loading={connecting} stops={stops} done={workDone} onToggle={(id) => { const item = stops.find((s) => s.id === id)?.item; if (!item) return; if (workDone.includes(id)) doneToday.take(item); else doneToday.put(item, workText({ zones: ground?.zones ?? [], beds: ground?.beds ?? [] }, item)); }} onGo={(item) => leaveBrief(item.id, () => runBrief(item))} active={hoverBrief} onHover={setHoverBrief} zoneLabel={zoneLabel} back={returned?.id}
            forecast={{ weather, thresholds, actuators: snapshot?.actuators ?? [], zoneIds: r.layout?.zones.map((z) => z.id) ?? [], onAsk: (question) => openChatWith(question, null), onPlace: () => openSection("settings") }} />
        )}
        {briefTab === "handover" && <Coming fallback={<p className="con-brief-none" role="status">{L("인수인계를 여는 중", "Opening the handover")}</p>}>
          <HandoverNote
            farmId={r.farmId}
            since={since.items}
            items={brief}
            sinceLabel={L(`${stamp(sinceIso)} 이후`, `Since ${stamp(sinceIso)}`)}
            hours={handoverHours}
            onHours={setHandoverHours}
            loading={connecting}
            records={records}
            source={{
              farmName: ground?.farm?.name ?? null, zones: ground?.zones ?? [], beds: ground?.beds ?? [], snapshot, connected: r.connected, thresholds,
              cycles: r.cycles, approvals: r.approvals, cases: r.cases, patrol: patrol.events, quiet: feedsLost ? null : quiet, stops, weather,
              // The tick of an older version has no hour, so it counts on its own day only.
              done: [...marksOn(r.farmId, "workDone", farmDay(Date.now() - 86_400_000)).filter((m) => m.at), ...doneToday.marks],
            }}
          />
        </Coming>}
      </div>
    </aside>
  );
  const locationForm = (
              <form className="con-settings-where" onSubmit={(e) => {
                e.preventDefault();
                // An empty field is not 0 (Number("") is 0, a point in the Atlantic).
                const read = (v: string) => (v.trim() === "" ? NaN : Number(v));
                const lat = read(location.latitude), lon = read(location.longitude);
                if (!location.label.trim() || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) {
                  setMessage(L("위치 이름과 위도(-90~90), 경도(-180~180)를 확인해 주세요.", "Check the name, the latitude (-90 to 90) and the longitude (-180 to 180)."));
                  return;
                }
                const at = { label: location.label.trim(), latitude: lat, longitude: lon };
                void savePlace(() => saveFarmLocation(r.farmId, at), () => weatherForecast(r.farmId)).then((end) => {
                  // The forecast on screen was the old place's.
                  if (end.saved) setWeather(end.weather ?? { configured: true, available: false, location: at });
                  setMessage(placeText(end, refusalText));
                });
              }}>
                <div className="con-settings-places">
                  {([["제주", "Jeju", 33.45, 126.56], ["철원", "Cheorwon", 38.15, 127.31], ["평창", "Pyeongchang", 37.37, 128.39], ["봉화", "Bonghwa", 36.89, 128.73]] as const).map(([ko, en, la, lo]) => (
                    <button type="button" className="con-btn" key={ko} onClick={() => setLocation({ label: L(ko, en), latitude: String(la), longitude: String(lo) })}>{L(ko, en)}</button>
                  ))}
                </div>
                <div className="con-settings-fields">
                  <label>{L("이름", "Name")}<input value={location.label} onChange={(e) => setLocation((v) => ({ ...v, label: e.target.value }))} /></label>
                  <label>{L("위도", "Latitude")}<input inputMode="decimal" value={location.latitude} onChange={(e) => setLocation((v) => ({ ...v, latitude: e.target.value }))} /></label>
                  <label>{L("경도", "Longitude")}<input inputMode="decimal" value={location.longitude} onChange={(e) => setLocation((v) => ({ ...v, longitude: e.target.value }))} /></label>
                </div>
                <button className="con-btn is-main">{L("위치 저장", "Save location")}</button>
                <RefNote kind="weather" compact />
              </form>
  );
  const devTools = (
              <details className="con-settings-dev">
                <summary>{L("개발과 검토 도구", "Developer and review tools")}</summary>
                <label className="con-settings-line is-check">
                  <input type="checkbox" checked={showModules} onChange={(e) => setShowModules(e.target.checked)} />
                  {L("화면에 모듈 위치 표시", "Show module locations on screen")}
                </label>
                <button type="button" className="con-settings-line" onClick={() => openSection("research")}>{L("연구 모듈 지도", "Research module map")}<FarmIcon name="chevron" /></button>
                <button type="button" className="con-settings-line" data-legacy="" onClick={onLegacy}>{L("기존 운영 콘솔", "Legacy operations console")}<FarmIcon name="chevron" /></button>
                <a className="con-settings-line" href={assetUrl("/answer-review.html")}>{L("연구용 답변 비교", "Research answer comparison")}<FarmIcon name="chevron" /></a>
              </details>
  );
  // A fault is said until it clears or is put away. The page that has nothing to draw says it by itself.
  const undrawn = !r.layout && (["map", "equipment", "crops", "business", "wall"].includes(view) || (!ground && ["climate", "log"].includes(view)));
  const lost = undrawn && !connecting;
  const trouble = r.error && r.error !== putAway && !lost ? faultText(r.error) : "";
  const waitingPage = (
    <Waiting
      failed={!connecting && (!snapshot || r.layoutState === "failed")}
      only={snapshot ? "layout" : "all"}
      reason={r.error}
      onRetry={() => void r.refresh()}
      onBack={snapshot && !onMain ? goMain : undefined}
      onLibrary={() => openLibrary()}
    />
  );
  const notice = (message || trouble) && (
    <div className="con-notice" role="status">
      <p>{message || trouble}</p>
      {!message && <button type="button" className="con-btn" onClick={() => void r.refresh()}>{L("다시 받기", "Try again")}</button>}
      <button type="button" className="con-btn is-icon" aria-label={L("안내 닫기", "Close notice")} onClick={() => (message ? setMessage("") : setPutAway(r.error))}><FarmIcon name="close" /></button>
    </div>
  );
  // A bed or a device fills the work area; a zone stays on the first screen's drawing, except on a phone.
  const solo = view === "map" && (stage === "bed" || stage === "device");
  const placed = solo || (view === "map" && narrow && stage === "zone");
  // The screen itself first: what is folded away, and on a phone lies further down, is drawn right behind it.
  const step = useInSteps(3, { go: !!r.layout || r.layoutState === "failed" || r.unreached });
  const panelShown = (view === "map" && stage !== "overview") || (view === "equipment" && stage === "device");
  boxPlace.current = { zone: panelShown ? selectedZone ?? null : null, device: deviceStage };
  // Without the farm's data a device in the address is still known by its kind, and there is nothing to stand in 3D.
  const unknownDevice = stage === "device" && !stageDevice && !connecting;
  const placeName = stage === "device" ? deviceName(deviceStage?.split(":")[1], stageDevice?.label ?? "") || label : stage === "bed" && bed ? place(bed.label) : label;
  const screenName = navItems.find((i) => i.id === view)?.label
    ?? ({ settings: L("설정", "Settings"), report: L("주간 보고서", "Weekly report"), research: L("연구 모듈 지도", "Research module map"), wall: L("벽걸이 화면", "Wall screen") } as Partial<Record<ConsoleView, string>>)[view] ?? "";
  const farmName = term(r.layout?.farm?.name ?? r.layout?.name) || L("우리 농장", "Our farm");
  const pageTitle = `${panelShown ? placeName : screenName} | ${farmName}`;
  useEffect(() => { document.title = pageTitle; }, [pageTitle]);
  // When the pressed button leaves with its screen, the keyboard goes on from the new screen's own start,
  // and back on the overview from the thing that was opened there.
  const spot = `${view}|${stage}|${selection?.bedId ?? ""}|${deviceStage ?? ""}|${selectedZone ?? ""}`;
  const lastSpot = useRef(spot);
  const shownItem = stage === "device" && deviceStage ? `device:${deviceStage}` : stage === "bed" && selection ? `bed:${selection.bedId}` : stage === "zone" && selectedZone ? `zone:${selectedZone}` : null;
  const lastItem = useRef(shownItem);
  // The way back to the briefing's row holds while the reader stays with the place it opened, its zone or its section.
  const around = `${view}|${selectedZone ?? ""}`;
  useEffect(() => {
    const left = leftBrief.current;
    if (!left || onMain) return;
    if (left.at === null) left.at = around; else if (left.at !== around) leftBrief.current = null;
  }, [around, onMain]);
  useLayoutEffect(() => {
    if (!returned || !onMain) return;
    keepMark(null);
    setReturned(null);
    // Before the page is drawn, and before the keyboard is sent to the plan.
    if (returned.tab === briefTab) standAgain(returned, pressed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returned, onMain]);
  useEffect(() => {
    if (lastSpot.current === spot) return;
    lastSpot.current = spot;
    const from = panelShown ? null : lastItem.current;
    lastItem.current = shownItem;
    if (!pressed) return;
    // A screen opened for the first time is still being fetched then: try until its heading is there.
    let tries = 0;
    const id = window.setInterval(() => {
      if (++tries > 40 || (document.activeElement && document.activeElement !== document.body)) return window.clearInterval(id);
      const back = from && document.querySelector<HTMLElement>(`.fm-world [data-item="${CSS.escape(from)}"]`);
      if (back) {
        // A device from the folded part of the phone's list: the list is as it was left.
        const fold = back.closest("details");
        if (fold) fold.open = true;
        back.focus({ preventScroll: true });
        back.scrollIntoView({ block: "nearest" });
        return;
      }
      const head = document.querySelector<HTMLElement>(panelShown ? ".con-panel:not([hidden]) [role='tab'][aria-selected='true']" : ".fm-world :is(h2, h3)");
      if (!head) return;
      if (!head.matches("button, a, [tabindex]")) head.tabIndex = -1;
      head.focus({ preventScroll: true });
    }, 120);
    return () => window.clearInterval(id);
  }, [spot, panelShown, shownItem]);
  // One key, one thing (console/shortcuts.ts). A listener that never changes calls whatever the screen can do now.
  const act = (a: ShortcutAction) => {
    switch (a.do) {
      case "find": setFinderOpen(true); return;
      case "chat": if (view === "wall") { openSection("map"); open("advisor"); } else if (chatOpen) closeChat(); else open("advisor"); return;
      case "refresh": void r.refresh(); return;
      case "wall": openSection(view === "wall" ? "map" : "wall"); return;
      case "theme": setTheme(resolved === "dark" ? "light" : "dark"); return;
      case "help": setKeysOpen(true); return;
      case "back": stepBack(); return;
      case "section": if (a.view === "library") openLibrary(); else openSection(a.view); return;
    }
  };
  const latest = useRef({ act, keysOn });
  latest.current = { act, keysOn };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const a = shortcutFor(pressOf(e));
      // Single keys can be turned off (settings); Ctrl K and Escape stay.
      if (!a || (!latest.current.keysOn() && a.do !== "find" && a.do !== "back")) return;
      if (a.do !== "back") e.preventDefault();
      latest.current.act(a);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  /** The machines left on manual in one zone, longest first: the equipment screen under that filter. */
  const listManual = (zoneId: string) => openSection("equipment", { f: "manual", z: zoneId });
  /** Every screen has its own address, so another person can be sent to exactly this one. */
  const copyAddress = () => void toClipboard(window.location.href).then((done) => setMessage(done
    ? L("이 화면의 주소를 복사했습니다. 받은 사람도 같은 화면이 열립니다.", "This screen's address is copied. It opens the same screen for whoever gets it.")
    : L("주소를 복사하지 못했습니다. 브라우저 주소창의 주소를 복사하세요.", "The address could not be copied. Copy it from the browser's address bar.")));
  // What the search box can do besides going to a place.
  const commands: ConsoleCommand[] = [
    { id: "chat", label: L("AI 상담 열기", "Open the AI advisor"), keys: "A", run: () => open("advisor") },
    ...(screen ? [{ id: "alarms", label: L("경보 보기", "See alerts"), run: () => setAlarmsOpen(true) }] : []),
    { id: "handover", label: L("인수인계 쓰기", "Write the shift handover"), run: () => { goMain(); openBriefTab("handover"); } },
    { id: "forecast", label: L("예상 수확량 보기", "See the expected harvest"), run: () => openSection("crops", { v: "forecast" }) },
    { id: "sale", label: L("판매나 지출 적기", "Write down a sale or a cost"), run: () => openSection("business", { v: "books" }) },
    { id: "orders", label: L("납품 예정 보기", "See the deliveries ahead"), run: () => openSection("business", { v: "orders" }) },
    { id: "work", label: L("오늘 작업 보기", "See today's work"), run: () => { goMain(); openBriefTab("work"); } },
    { id: "report", label: L("주간 보고서 보기", "See the weekly report"), run: () => openSection("report") },
    { id: "wall", label: L("벽걸이 화면 열기", "Open the wall screen"), keys: "W", run: () => openSection("wall") },
    { id: "address", label: L("이 화면의 주소 복사", "Copy this screen's address"), run: copyAddress },
    { id: "refresh", label: L("값 새로 받기", "Refresh the readings"), keys: "R", run: () => void r.refresh() },
    { id: "theme", label: resolved === "dark" ? L("밝은 화면으로 바꾸기", "Switch to the light screen") : L("어두운 화면으로 바꾸기", "Switch to the dark screen"), keys: "D", run: () => setTheme(resolved === "dark" ? "light" : "dark") },
    { id: "lang", label: lang === "ko" ? L("영어로 바꾸기", "Switch to English") : L("한국어로 바꾸기", "Switch to Korean"), run: () => setLang(lang === "ko" ? "en" : "ko") },
    { id: "settings", label: L("설정 열기", "Open settings"), run: () => openSection("settings") },
    { id: "tour", label: L("사용법 다시 보기", "Show the tour again"), run: startTour },
    { id: "keys", label: L("단축키 보기", "Keyboard shortcuts"), keys: "?", run: () => setKeysOpen(true) },
    ...(onHome ? [{ id: "home", label: L("첫 화면으로", "Home page"), run: onHome }] : []),
  ];
  const housePlan = r.layout && (
    <HousePlan
      layout={r.layout}
      snapshot={snapshot}
      connected={r.connected}
      selection={selection}
      selectedZone={selectedZone}
      selectedDevice={deviceStage}
      progress={progress}
      cycles={r.cycles}
      cropsRead={r.cyclesState === "ready"}
      plantScales={plantScales}
      layers={{ ...layers, route: !solo && layers.route }}
      onSelectBed={openBed}
      onSelectZone={selectZone}
      onSelectDevice={chooseDevice}
      onSelectManual={listManual}
      cameras={planCameras}
      onSelectCamera={(id) => { openSection("camera", { c: id }); setCameraFocus(id); }}
      pins={solo ? [] : pins}
      activePin={hoverBrief}
      onPinHover={setHoverBrief}
      onPin={(id) => { const item = brief.find((i) => i.id === id); if (item) runBrief(item); }}
    />
  );
  const modelWait = <p className="con-stage-wait" role="status">{L("3D 모형 준비 중", "Preparing the 3D model")}</p>;
  // What the 3D stands on: whose readings, why the plants are this size, what the machine reaches, and a change on its way.
  const stageNotes = stage === "bed" ? [
    L(`센서: ${zoneLabel(selectedZone)} 공용`, `Sensors: shared in ${zoneLabel(selectedZone)}`),
    ...(cycle ? [growthText(growthDisplay(cycle, Date.now(), guidePeriod[cropKey(cycle)]))] : []),
    ...(cycle && cycle.initial_count > PLANTS_DRAWN ? [L(`${PLANTS_DRAWN}포기까지만 그려 남은 비율로 보여 줍니다`, `At most ${PLANTS_DRAWN} plants are drawn, in the share that remains`)] : []),
  ] : stageReach ? [L(`${stageReach}: ${zoneLabel(selectedZone)} 베드 ${stageBeds}개`, `${stageReach}: ${stageBeds} ${stageBeds === 1 ? "bed" : "beds"} in ${zoneLabel(selectedZone)}`)] : [];
  const stageProgress = stageDevice ? progress[stageDevice.key] : undefined;
  // A report opened from the log is still a page of the log, on the bar too.
  const barView = view === "report" ? reportBack(params).view : view;
  return (
    <div
      className={`farmer-workspace con is-${stage} is-view-${view} ${placed || (narrow && view === "equipment" && stage === "device") ? "has-place" : ""} ${reader ? "has-reader" : ""} ${contrast ? "high-contrast" : ""} ${showModules ? "show-modules" : ""} ${chatOpen ? "has-chat" : ""} ${steady ? "" : "is-settling"}`}
      data-theme={resolved}
      data-still={still || undefined}
    >
      <button type="button" className="con-skip" onClick={() => { const world = document.querySelector<HTMLElement>(".fm-world"); (world && getComputedStyle(world).visibility !== "hidden" ? world : document.getElementById("farm-chat"))?.focus(); }}>{L("본문 바로 가기", "Skip to the content")}</button>
      <TopBar
        farmName={farmName}
        items={navItems}
        view={barView}
        onView={(next) => (next === "library" ? openLibrary() : openSection(next))}
        onHome={onHome}
        onSearch={() => setFinderOpen(true)}
        alarm={snapshot ? {
          // Alerts of one fault count once, as on the alert desk and in the log.
          count: standing.length,
          tone: !standing.length ? "none" : worst?.severity === "critical" ? "danger" : "attention",
          open: alarmsOpen,
          title: worst ? `${worst.zoneId ? `${zoneLabel(worst.zoneId)}, ` : ""}${incidentsText([worst, ...standing.filter((i) => i !== worst)])}` : L("풀리지 않은 경보 없음", "No open alerts"),
          onToggle: () => setAlarmsOpen((v) => !v),
        } : null}
        live={live}
        onRefresh={() => void r.refresh()}
        chatOpen={chatOpen}
        onChat={() => (chatOpen ? closeChat() : open("advisor"))}
        onHelp={startTour}
        settingsOpen={barView === "settings" || barView === "research"}
        onSettings={() => (view === "settings" ? goMain() : openSection("settings"))}
      />
      {alerted.spoken}
      {alerted.names.length > 0 && view !== "wall" && !tourOpen && !alarmsOpen && (
        <UrgentNotice names={alerted.names} onOpen={() => setAlarmsOpen(true)} onClose={() => { alerted.close(); document.querySelector<HTMLElement>(".con-alarm")?.focus({ preventScroll: true }); }} />
      )}

      <main className={`fm-world ${view !== "map" ? "is-section" : ""}`} tabIndex={-1}>
        {/* Said on every screen while the farm's operation is paused or stopped: nothing here moves then. */}
        <OperatingPanel farmId={r.farmId} compact />
        {notice && !panelShown && view !== "settings" && notice}
        <Guard name={L(`${screenName} 화면`, `The ${screenName} screen`)} at={`${view}|${stage}|${flat}`} onLeave={view === "map" && stage === "overview" ? undefined : goMain}>
        {undrawn && !(ground && view === "map" && !placed) && waitingPage}
        {ground && view === "map" && !placed && (
          <div className="con-overview">
            <Readouts layout={ground} snapshot={snapshot} thresholds={thresholds} connected={r.connected} selectedZone={selectedZone} turned={phone} failed={!snapshot && !connecting} mendedAt={mendedAt} onZone={selectZone} onReading={(key) => openSection("climate", { m: key })} />
            {/* On a phone the brief comes right after the readings, then the beds. */}
            {narrow && briefPanel}
            {!r.layout ? waitingPage : <>
              {!narrow && <PlanTools mode={wholeModel ? "model" : "plan"} onMode={(mode) => setParams(mode === "model" ? { v: "3d" } : {})} layers={layers} onLayers={setLayers} cameras={planCameras.length > 0} onWall={() => openSection("wall")} onNearModel={modelAhead} />}
              {narrow ? step > 0 && (
                <FarmPlanList
                  layout={r.layout}
                  snapshot={snapshot}
                  connected={r.connected}
                  selection={selection}
                  selectedZone={selectedZone}
                  selectedDevice={deviceStage}
                  progress={progress}
                  cycles={r.cycles}
                  cropsRead={r.cyclesState === "ready"}
                  plantScales={plantScales}
                  onSelectBed={openBed}
                  onSelectZone={selectZone}
                  onSelectDevice={chooseDevice}
                  onSelectManual={listManual}
                />
              ) : (
                <div className="con-stagebox" onPointerOver={towardPlace} onFocus={towardPlace}>
                  {wholeModel ? (
                    <Coming fallback={modelWait}>
                      <FarmModel
                        // It asks once, as it opens, whether to move: opened again when that changes.
                        key={String(still)}
                        layout={r.layout}
                        snapshot={snapshot}
                        connected={r.connected}
                        selectedZone={selectedZone}
                        cycles={r.cycles}
                        plantScales={plantScales}
                        thresholds={thresholds}
                        progress={progress}
                        onSelectBed={openBed}
                        onSelectZone={selectZone}
                        onSelectDevice={chooseDevice}
                        onFallback={() => setParams({})}
                      />
                    </Coming>
                  ) : housePlan}
                </div>
              )}
            </>}
            <RecentEvents rows={eventRows} count={narrow ? 5 : 3} state={r.recordsState} missing={worstOf(records, Object.values(LOG_FROM)) === "failed"} onAll={() => openSection("log")} onOpen={openEvent} />
          </div>
        )}
        {r.layout && placed && (
          <div className="con-stage">
            <PlaceBar
              trail={[
                { label: L("현황", "Overview"), onGo: showPlan },
                ...(stage !== "zone" && selectedZone ? [{ label: zoneLabel(selectedZone), onGo: () => selectZone(selectedZone) }] : []),
              ]}
              name={placeName}
            >
              {solo && narrow && !unknownDevice && <button type="button" className="con-btn" aria-expanded={phoneStage} onClick={() => setPhoneStage((v) => !v)}>{phoneStage ? L("3D 접기", "Hide 3D") : L("3D 보기", "View in 3D")}</button>}
              {solo && !narrow && stage === "bed" && !flat && selection && (
                <button type="button" className="con-btn" aria-pressed={tierZoom} onClick={() => setTierZoom((v) => !v)}>{L(`${selection.tier}단 크게 보기`, `Close-up of tier ${selection.tier}`)}</button>
              )}
              {solo && !narrow && !unknownDevice && (
                <div className="con-seg" role="group" aria-label={L("보기", "View")}>
                  <button type="button" aria-pressed={flat} onClick={() => setFlat(true)}>{L("배치도", "Plan")}</button>
                  <button type="button" aria-pressed={!flat} onClick={() => setFlat(false)}>{L("3D 모형", "3D model")}</button>
                </div>
              )}
            </PlaceBar>
            {solo && (!narrow || (phoneStage && !unknownDevice)) && (
              <div className="con-stagebox">
                {(flat || unknownDevice) && !narrow ? housePlan : (
                  <Coming fallback={modelWait}>
                    <FarmBench
                      key={String(still)}
                      layout={r.layout}
                      selection={selection}
                      device={stage === "device" ? stageDeviceSpec : null}
                      cycles={r.cycles}
                      plantScales={plantScales}
                      cues={stage === "bed" ? cues : null}
                      tierFocus={stage === "bed" && tierZoom}
                      live={r.connected}
                      onCue={openCue}
                      onSelect={(s) => choose(s, stage === "bed" && s.bedId === selection?.bedId)}
                      onFallback={() => { setFlat(true); setPhoneStage(false); }}
                    >
                      {(stageNotes.length > 0 || stageProgress) && (
                        <ul className="con-stage-notes">
                          {stageProgress && <li className={`is-${stageProgress.state}`} role="status">{progressText(stageProgress)}</li>}
                          {stageNotes.map((text) => <li key={text}>{text}</li>)}
                        </ul>
                      )}
                    </FarmBench>
                  </Coming>
                )}
              </div>
            )}
          </div>
        )}
        <Coming fallback={<p className="con-empty" role="status">{L("화면을 여는 중", "Opening the screen")}</p>}>
        {view === "research" && (
          <ModuleMap
            onBack={showPlan}
            showTags={showModules}
            onToggleTags={() => setShowModules((v) => !v)}
            onGo={(target) => {
              if (target === "plan") { showPlan(); return; }
              if (target === "camera") { openSection("camera"); setCameraFocus("multiview"); return; }
              // Show it on a bed that has something to show: the first bed with a saved answer, else one in an alerted zone.
              const alertZone = alerts[0]?.zoneId;
              const answered = r.turns.map((t) => t.queryContext?.bedId).find(Boolean);
              const bedTarget = r.layout?.beds.find((b) => b.id === answered) ?? r.layout?.beds.find((b) => b.zone_id === alertZone) ?? r.layout?.beds[0];
              if (!bedTarget) return;
              setShowModules(true);
              choose({ bedId: bedTarget.id, tier: bedTarget.tiers[0]?.tier ?? 1 });
              requestAnimationFrame(() => open(target === "advisor" ? "advisor" : target === "devices" ? "devices" : "state"));
            }}
          />
        )}
        </Coming>
        {view === "library" && (
          <Coming fallback={<p className="con-empty" role="status">{L("자료실을 여는 중", "Opening the library")}</p>}>
            <Library
              farmId={r.farmId}
              focus={libraryFocus}
              metricKeys={[...new Set((snapshot?.metrics ?? []).map((m) => m.key))]}
              metricLabel={(key) => term(snapshot?.metrics.find((m) => m.key === key)?.label ?? key)}
              onOpenReading={openReadingFromLibrary}
              answerKept={(id) => r.turns.some((t) => t.responseId === id)}
              onOpenAnswer={openAnswerFromLibrary}
              placeOf={turnPlace}
            />
          </Coming>
        )}
        <Coming fallback={<p className="con-empty" role="status">{L("화면을 여는 중", "Opening the screen")}</p>}>
        {view === "report" && (
          <WeeklyReport farmId={r.farmId} layout={r.layout} cycles={r.cycles} cases={r.cases} approvals={r.approvals} records={records} loading={connecting} onBack={leaveReport} back={reportBack(params).view === "log" ? L("기록", "Log") : L("설정", "Settings")} />
        )}
        {view === "settings" && (
          <Settings
            farmId={r.farmId}
            notice={notice}
            theme={theme}
            setTheme={setTheme}
            lang={lang}
            setLang={setLang}
            contrast={contrast}
            setContrast={setContrast}
            privateRemote={privateRemote}
            askPrivateRemote={consentLost ? readConsent : undefined}
            onPrivateRemote={togglePrivateRemote}
            notify={notify}
            notifyState={notifyState}
            onNotify={toggleNotify}
            locationSummary={forecastNote(weather)}
            locationForm={locationForm}
            onLibrary={() => openLibrary()}
            onReport={() => openSection("report")}
            onLog={() => openSection("log")}
            onCamera={() => openSection("camera")}
            links={{
              server: `${live.text}. ${snapshot ? L(`${stamp(lastAt)}까지 받았습니다.`, `Received up to ${stamp(lastAt)}.`) : L("아직 받은 값이 없습니다.", "No values received yet.")}`,
              source: sourceText(snapshot),
              cameras: camerasText(feeds, `${cameraSummary(r.layout).text}.`),
              cameraRecords: cameraRecordsText(patrol),
              onServer: async () => {
                await Promise.all([r.refreshLive(), r.refresh()]);
                return !r.came("live") ? L("지금 값을 받지 못했습니다.", "The current values did not arrive.") : !r.came("full") ? L("일부를 받지 못했습니다.", "Some of it did not arrive.") : "";
              },
              onCameras: async () => {
                const [video, kept] = await Promise.all([feeds.reload(), patrol.reload()]);
                return !video && !kept ? L("영상과 기록을 받지 못했습니다.", "The video and the records did not arrive.") : !video ? L("영상을 받지 못했습니다.", "The video did not arrive.") : !kept ? L("기록을 받지 못했습니다.", "The records did not arrive.") : "";
              },
            }}
            onTour={startTour}
            onHome={onHome}
            devTools={devTools}
          />
        )}
        </Coming>
        {screen && (
          <Coming fallback={<p className="con-empty" role="status">{L("화면을 여는 중", "Opening the screen")}</p>}>
            {view === "climate" && <Climate {...screen} />}
            {view === "equipment" && r.layout && <Equipment {...screen} />}
            {view === "crops" && r.layout && <Crops {...screen} />}
            {view === "log" && <EventBook {...screen} />}
            {view === "business" && r.layout && <Business {...screen} />}
          </Coming>
        )}
        {view === "camera" && (
          <Coming fallback={<p className="con-empty" role="status">{L("카메라를 불러오는 중", "Loading the cameras")}</p>}>
            <CameraView farmId={r.farmId} layout={r.layout} selectedZone={selectedZone} zoneLabel={zoneLabel} patrol={patrol} feeds={feeds} focusCamera={cameraFocus} onAsk={(q, zone, bedId) => openChatWith(q, zone, bedId)} params={params} setParams={setParams} />
          </Coming>
        )}
        </Guard>
      </main>

      {!narrow && briefPanel}
      <Guard name={L("작업 패널", "The work panel")} at={spot} quiet={!panelShown}>
      {(panelShown || step > 1) && <WorkPanel
        runtime={r}
        farm={farm}
        hidden={!panelShown}
        onClose={narrow ? undefined : view === "equipment" ? clearPlace : stage === "zone" ? showPlan : undefined}
        stage={stage}
        tab={tab}
        visited={visited}
        onTab={open}
        panelRef={panelRef}
        selection={selection}
        bed={bed}
        cycle={cycle}
        zoneId={selectedZone}
        title={label}
        zoneTone={zoneTone}
        zoneStatus={zoneStatus}
        metrics={metrics}
        thresholds={thresholds}
        zoneLabel={zoneLabel}
        brief={brief}
        advice={advice}
        onBrief={runBrief}
        onAsk={askBrief}
        onReview={review}
        onReader={setReader}
        feed={bed && stage !== "device" ? feeds.live?.find((f) => f.bed_id === bed.id) : undefined}
        prevBed={prevBed}
        nextBed={nextBed}
        onSelect={choose}
        deviceKey={deviceStage}
        deviceFocus={deviceFocus}
        onDevice={(key) => { setDeviceFocus(`${key}#${Date.now()}`); open("devices"); }}
        progress={progress}
        sensorSuspect={sensorSuspect}
        deviceStateText={deviceStateText}
        allReadings={readingsOpen}
        onAllReadings={setReadingsOpen}
        expandedReading={expandedReading}
        onExpandReading={setExpandedReading}
        pending={pending}
        executing={executing}
        message={message}
        unconfirmed={unconfirmed}
        onResume={(p) => { if (!awaiting()) setPending({ ...p, uncertain: true }); }}
        onAllow={() => (pending?.uncertain ? void recheck() : execute())}
        onAgain={() => pending && putQuestion({ ...pending.draft, id: crypto.randomUUID() }, pending)}
        onCancel={() => {
          setPending(null);
          void r.refreshRecords();
        }}
        onGiveUp={() => {
          if (!pending?.refused || executionLock.current) return;
          forgetControl(r.farmId, pending);
          setPending(null);
          setMessage(givenUpText());
        }}
        onError={setMessage}
        notice={pending ? null : notice}
        nudge={nudge && !chatOpen && !tourOpen && (
          <NudgeNote item={nudge} zoneLabel={zoneLabel} onGo={() => { dismissNudge(); runBrief(nudge); }} onAsk={nudge.ask ? () => { dismissNudge(); askBrief(nudge); } : undefined} onClose={() => { dismissNudge(); document.querySelector<HTMLElement>(".con-panel:not([hidden]) [role='tab'][aria-selected='true']")?.focus({ preventScroll: true }); }} />
        )}
        privateRemote={privateRemote}
        go={go}
      />}
      </Guard>
      {tourOpen && <Guard name={L("사용법", "The tour")} at="tour" onShut={() => { setTourOpen(false); setTourSeen(true); }}><Coming fallback={null}><Tutorial onClose={() => { setTourOpen(false); setTourSeen(true); }} /></Coming></Guard>}
      <Guard name={L("AI 상담", "The AI advisor")} at={String(chatOpen)} quiet={!chatOpen}>
      <Coming fallback={chatOpen && <section id="farm-chat" className="fm-chat" aria-label={L("AI 상담", "Ask AI")}><p className="con-empty" role="status">{L("상담을 여는 중", "Opening the advisor")}</p></section>}>
      {(chatOpen || step > 2) && <ChatPanel
        open={chatOpen}
        whole={narrow}
        chatRef={chatRef}
        onClose={closeChat}
        label={label}
        farmId={r.farmId}
        zoneId={selectedZone ?? null}
        bedId={selection?.bedId ?? null}
        turn={turn ?? undefined}
        turns={r.turns}
        history={chatHistory}
        focusResponseId={focusAnswer}
        busy={r.busy}
        sending={sending}
        error={r.error || chatError}
        unread={r.unreadAnswer}
        live={{ snapshot, connected: r.connected }}
        placeOf={turnPlace}
        suggestions={suggestions}
        questionLabel={questionLabel}
        question={question}
        setQuestion={setQuestion}
        onAsk={sendQuestion}
        onReview={reviewAt}
        onRecheck={(responseId) => {
          setChatError("");
          void r.recheck(responseId).catch((e) => setChatError(String(e.message)));
        }}
        zoneLabel={zoneLabel}
        lang={lang}
        farmConsent={privateRemote}
        onOpenSettings={() => { if (!wide) setChatOpen(false); openSection("settings"); }}
        onOpenLibrary={() => openLibrary()}
        onOpenSource={setReader}
        sources={sources}
        sourceIds={sourceIds}
        setSourceIds={setSourceIds}
        loadSources={() => void loadSources()}
        sourceLoading={sourceLoading}
      />}
      </Coming>
      </Guard>
      {screen && r.layout && view === "wall" && (
        <Guard name={L("벽걸이 화면", "The wall screen")} whole onLeave={goMain}>
          <Coming fallback={null}><Wall {...screen} recordsState={r.recordsState} /></Coming>
        </Guard>
      )}
      <Guard
        name={alarmsOpen ? L("경보 목록", "The alert list") : keysOpen ? L("단축키 창", "The shortcut window") : L("찾기 창", "The search window")}
        at={`${finderOpen}|${keysOpen}|${alarmsOpen}`}
        onShut={() => { setFinderOpen(false); setKeysOpen(false); setAlarmsOpen(false); }}
      >
      {finderOpen && <Coming fallback={null}><Finder {...findable} commands={commands} onClose={() => setFinderOpen(false)} /></Coming>}
      {keysOpen && <Coming fallback={null}><ShortcutHelp onClose={() => setKeysOpen(false)} /></Coming>}
      {screen && alarmsOpen && (
        <Coming fallback={null}>
          <AlarmDesk
            {...screen}
            onClose={() => setAlarmsOpen(false)}
            onAcknowledge={acknowledgeAlert}
            onGo={(alert) => { setAlarmsOpen(false); const item = brief.find((i) => i.alertId === alert.id); if (item) runBrief(item); else if (alert.zoneId) selectZone(alert.zoneId); }}
          />
        </Coming>
      )}
      </Guard>
      {narrow && (
        <TabBar
          items={navItems}
          view={barView}
          onView={(next) => (next === "library" ? openLibrary() : openSection(next))}
          chatOpen={chatOpen}
          onChat={() => (reader ? setReader(null) : chatOpen ? closeChat() : open("advisor"))}
          onSettings={() => openSection("settings")}
          onHelp={startTour}
          onHome={onHome}
        />
      )}
      {reader && (
        <Guard name={L("원문 창", "The source window")} at={reader.passages[0]?.documentId} onShut={() => setReader(null)}><Coming fallback={null}><DocReader
          farmId={r.farmId}
          target={reader}
          beside={chatOpen && !narrow}
          onClose={() => setReader(null)}
          onOpenLibrary={(documentId, quote) => openLibrary(documentId, quote)}
        /></Coming></Guard>
      )}
    </div>
  );
}
