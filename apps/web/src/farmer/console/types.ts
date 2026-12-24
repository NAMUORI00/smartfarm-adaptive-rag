import type { CropCycle, FarmLayout } from "../../farm-spatial";
import type { AdvisorTurn, Approval, AuditEvent, CultivationStrategyThreshold, DashboardSnapshot, FarmId, OperationCase } from "../../types";
import type { CameraFeed, PatrolEvent } from "../../video-api";
import type { BriefItem } from "../ai-brief";
import type { LogRow } from "./log-rows";
import type { ReadState, RecordStates } from "./record-state";
import type { DeviceProgress } from "../device-progress";
import type { ConsoleView } from "./route";

/** Everything a screen can send the reader to. The workspace owns the state behind these; a screen only asks. */
export type ConsoleGo = {
  /** Another section, with what it should remember in its address. */
  section: (view: ConsoleView, params?: Record<string, string>) => void;
  /** A zone, a bed or a device on the first screen, with its panel beside it. */
  zone: (zoneId: string) => void;
  bed: (bedId: string, tier?: number) => void;
  device: (key: string) => void;
  /** A bed's harvest record form, ready to fill. */
  harvest: (bedId: string, tier: number) => void;
  /** A device's state and controls beside the equipment section, without leaving it. */
  controls: (key: string) => void;
  /** One reading in its zone's panel, opened with its guide and range. */
  reading: (key: string, zoneId: string) => void;
  camera: (cameraId?: string | null) => void;
  /** Asks the advisor about a place; the advisor opens beside the screen. */
  ask: (question: string, at?: { zoneId?: string | null; bedId?: string | null }) => void;
  answer: (turn: AdvisorTurn) => void;
  library: (documentId?: string | null, quote?: string | null) => void;
  report: () => void;
};

export type ConsoleScreenProps = {
  farmId: FarmId;
  layout: FarmLayout;
  snapshot: DashboardSnapshot | null;
  /** False while readings do not arrive: the last values stay and are said to be old. */
  connected: boolean;
  /** True until the first reply, good or bad: nothing has failed yet. */
  connecting: boolean;
  thresholds: CultivationStrategyThreshold[];
  cycles: CropCycle[];
  /** Whether the crop records were read: an empty list means "nothing planted" only when they were. */
  cyclesState: "loading" | "ready" | "failed";
  /** The same for each of the farm's lists. Words for it are in record-state.ts. */
  records: RecordStates;
  /** Whether the past hours behind the readings came. The readings of now arrive on their own. */
  trendsState: ReadState;
  /** Asks the farm for everything again. */
  refresh: () => Promise<unknown>;
  /** Drawn plant size per crop cycle, 0 to 1 (growth-display.ts). */
  plantScales: Record<string, number>;
  approvals: Approval[];
  cases: OperationCase[];
  turns: AdvisorTurn[];
  cameraRecords: PatrolEvent[];
  /** The farm's cameras with what each last recorded and read; null until the list arrives. */
  feeds: CameraFeed[] | null;
  audit: AuditEvent[];
  /** "먼저 볼 곳": every open item, most pressing first, as the briefing lists it. */
  brief: BriefItem[];
  /** Goes to a briefing item's place with the right tool open, as its button does. */
  openBrief: (item: BriefItem) => void;
  progress: Record<string, DeviceProgress>;
  /** Alerts, device changes, AI answers and camera reads as one list, latest first. */
  events: LogRow[];
  /** The device whose controls stand beside the section, if any. */
  selectedDevice: string | null;
  narrow: boolean;
  zoneLabel: (id?: string | null) => string;
  /** What the section keeps in its address after "?": filters, chosen readings, a period. */
  params: Record<string, string>;
  setParams: (next: Record<string, string>) => void;
  go: ConsoleGo;
};

/** Something the search box can do besides going to a place. */
export type ConsoleCommand = { id: string; label: string; hint?: string; /** Shown at the right, e.g. "3" or "Ctrl K". */ keys?: string; run: () => void };
