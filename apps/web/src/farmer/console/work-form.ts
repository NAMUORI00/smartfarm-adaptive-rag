import type { RecordDraft } from "../assist-api";
import { backendText, getLang, josa, L } from "../i18n.ts";
import { isRecord } from "../storage.ts";
import { troubleText } from "./chat-answer.ts";
import { busyText, replyKind } from "./work-reply.ts";

/** One field as the browser checked it. */
export type FieldCheck = {
  /** The field's name on screen: "수확한 무게". */ label: string; /** "kg", "포기". */ unit?: string;
  type: string; min?: string; max?: string;
  missing?: boolean; bad?: boolean; under?: boolean; over?: boolean; step?: boolean;
};

const DATES = ["date", "datetime-local"];

/** What to put right in one field, or "" when it can be saved as it is. */
export function fieldFault(f: FieldCheck): string {
  const unit = f.unit === "%" ? "%" : f.unit ? L(f.unit, ` ${f.unit}`) : "";
  if (f.bad) return DATES.includes(f.type) ? L("날짜를 끝까지 적으세요.", "Finish the date.") : L("숫자로 적으세요.", "Enter a number.");
  if (f.missing) return DATES.includes(f.type)
    ? L(`${f.label}${josa(f.label, "을", "를")} 고르세요.`, `Choose the ${f.label.toLowerCase()}.`)
    : L(`${f.label}${josa(f.label, "을", "를")} 적으세요.`, `Enter the ${f.label.toLowerCase()}.`);
  if (f.over) return DATES.includes(f.type)
    ? L("지금보다 늦은 시각은 적을 수 없습니다.", "The time cannot be later than now.")
    : L(`${f.max}${unit} 이하로 적으세요.`, `Enter ${f.max} or less.`);
  if (f.under) {
    const least = Number(f.min);
    return least > 0 && least < 1 ? L("0보다 크게 적으세요.", "Enter more than 0.") : L(`${f.min}${unit} 이상으로 적으세요.`, `Enter ${f.min} or more.`);
  }
  if (f.step) return f.min?.includes(".") ? L("소수점 아래 셋째 자리까지 적을 수 있습니다.", "Up to three decimal places can be entered.") : L("소수점 없이 적으세요.", "Enter a whole number.");
  return "";
}

/** The dates of a new crop have to follow one another: planted, then the first day of harvest, then the last. */
export function harvestDateFaults(planted: string, from: string, to: string): Record<string, string> {
  if (from && planted && from < planted) return { from: L("정식일보다 빠릅니다.", "This is before the planting date.") };
  if (to && !from) return { from: L("끝을 적으면 시작도 적어야 합니다.", "A last day needs a first day too.") };
  if (from && to && to < from) return { to: L("시작보다 빠릅니다.", "This is before the first day.") };
  return {};
}

/** Why a record was not saved, in the reader's language: the layer below words its refusals in Korean only. */
export function saveFailure(e: unknown): string {
  const status = (e as { status?: number } | null)?.status ?? 0, text = e instanceof Error ? e.message : "";
  if (status === 429) return busyText();
  if (status === 409 && !/재배|단|수확|기록/.test(text)) return L("그사이 기록이 달라졌습니다. 최신 기록을 확인하고 다시 저장하세요.", "The record changed meanwhile. Check the latest one and save again.");
  if (getLang() === "ko" && /[가-힣]/.test(text)) return text;
  if (status === 403) return (globalThis as { __smartfarmReplay?: unknown }).__smartfarmReplay
    ? L("공개 데모는 저장하지 않습니다.", "This public demo replays recorded data and saves nothing.")
    : L("지금은 저장할 수 있는 권한이나 조건이 아닙니다.", "Saving is not permitted under the present rights or conditions.");
  if (status === 409) return L("그사이 기록이 달라졌습니다. 최신 기록을 확인하고 다시 저장하세요.", "The record changed meanwhile. Check the latest one and save again.");
  if (status === 422) return L("적은 내용을 다시 확인하세요.", "Check what was entered.");
  return L("저장하지 못했습니다.", "Could not be saved.");
}

const statusOf = (e: unknown) => (e as { status?: number } | null)?.status ?? 0;

/** Whether asking once more can help: the server failed, never answered or was too busy, rather than turned the request down. */
export const worthRetry = (e: unknown) => replyKind(e) !== "refused";

/** The farm's place was sent. Keeping it and fetching its forecast are two things, and one that fails does not speak for the other. */
export type PlaceEnd<W> = { saved: true; /** Null when it did not come. */ weather: W | null } | { saved: false; error: unknown };
export async function savePlace<W>(save: () => Promise<unknown>, forecast: () => Promise<W>): Promise<PlaceEnd<W>> {
  try { await save(); } catch (error) { return { saved: false, error }; }
  return { saved: true, weather: await forecast().catch(() => null) };
}
/** `refusal` words why the farm said no. */
export function placeText(end: PlaceEnd<{ configured: boolean; available?: boolean }>, refusal: (e: unknown) => string): string {
  if (!end.saved) return replyKind(end.error) === "busy" ? busyText() : replyKind(end.error) === "refused" ? refusal(end.error)
    : L("응답을 받지 못해 농장 위치가 저장됐는지 모릅니다. 다시 저장해도 됩니다.", "No reply came, so it is not known whether the farm location was saved. It can be saved again.");
  return end.weather?.available ? L("농장 위치를 저장했습니다. 날씨 준비 알림에 씁니다.", "Farm location saved for weather alerts.")
    : L("농장 위치는 저장했습니다. 날씨 예보는 받지 못했습니다. 10분 안에 다시 받아 봅니다.", "The farm location is saved. The forecast did not come; it is fetched again within 10 minutes.");
}

/**
 * Why something could not be read, in the reader's language. What the server
 * writes for people is Korean; its other lines are for developers, and its
 * catch-all lines do not say what is missing. Both give way to `own`.
 */
export function readFailure(e: unknown, own: string): string {
  if (!statusOf(e)) return L("서버에 연결되지 않습니다. 네트워크를 확인하세요.", "The server cannot be reached. Check the network.");
  const text = e instanceof Error ? e.message.trim() : "";
  // The demo refuses in the screen's own language (demo/replay.ts).
  if (/^공개 데모|^This public demo|the demo's recording/.test(text)) return text;
  if (!/[가-힣]/.test(text) || /^(농장 정보를 불러오지|요청 결과를 확인하지) 못했습니다/.test(text)) return own;
  const said = troubleText(backendText(text));
  return getLang() === "ko" || !/[가-힣]/.test(said) ? said : own;
}

/** A record on its way to the farm's books: where it goes and what it says. */
export type RecordWrite = { path: string; payload: Record<string, unknown> };
export const isWrite = (value: unknown): value is RecordWrite => isRecord(value) && typeof value.path === "string" && isRecord(value.payload);
/** How a save ended: on record, turned down, or without an answer. Without one it is kept, and asked about again. */
export type SaveEnd = "saved" | "refused" | "unsure";

/** Which record a write is, so an unanswered one can be told from the others: "수확 0.3kg". */
export function writeWords({ payload }: RecordWrite): string {
  const { kind, cycles, weight_kg: weight, growth_percent: growth } = payload;
  if (Array.isArray(cycles)) return L(`새 재배 ${cycles.length}곳`, `New crop, ${cycles.length} ${cycles.length === 1 ? "place" : "places"}`);
  const name = kind === "harvest" ? L("수확", "Harvest") : kind === "observation" ? L("자람 정도", "Growth") : kind === "closure" ? L("재배 종료", "Cycle end") : L("정정", "Correction");
  return `${name}${typeof weight === "number" ? ` ${weight}kg` : typeof growth === "number" ? ` ${growth}%` : ""}`;
}

/** What a draft still lacks: the server's own line when it is in the reader's language, otherwise the fields that are empty. */
export function draftLacks({ draft: d, missing, message }: Pick<RecordDraft, "draft" | "missing" | "message">): string {
  if (!missing.length && !message) return "";
  const ours = (text: string) => /[가-힣]/.test(text) === (getLang() === "ko");
  if (message && ours(message)) return message;
  const empty = !d.kind ? [L("기록 종류", "kind of record")]
    : d.kind === "observation" ? (d.growth_percent === null ? [L("자람 정도", "growth")] : [])
    : [...(d.weight_kg === null ? [L("수확한 무게", "weight harvested")] : []), ...(d.removed_count === null ? [L("재배를 마친 포기", "plants finished")] : [])];
  return empty.length ? L(`빠진 항목: ${empty.join(", ")}`, `Missing: ${empty.join(", ")}`) : L("읽지 못한 내용이 있습니다. 문장을 고쳐 다시 만드세요.", "Some of it could not be read. Reword the sentence and try again.");
}
