import { L } from "../i18n.ts";
import { changeText, machineName } from "./log-words.ts";

/** The farm's stored records of work, as the search over them asks for and names them. */
export type LogEvent = { id: string; event_type: string; created_at: string; details: Record<string, unknown> };
export type LogFilter = { kind: string; place: string; tier: string; date: string };

const DAY = 86_400_000;

/** The search the server knows: a kind, a bed or a zone with its tier, and one day in farm time. */
export function logQuery(f: LogFilter, cursor?: number | null): string {
  const query = new URLSearchParams({ kind: f.kind });
  if (f.place) query.set(f.place.startsWith("bed-") ? "bed_id" : "zone_id", f.place);
  if (f.tier && f.place.startsWith("bed-")) query.set("tier", f.tier);
  if (cursor) query.set("cursor", String(cursor));
  const from = f.date ? Date.parse(`${f.date}T00:00:00+09:00`) : NaN;
  if (Number.isFinite(from)) {
    query.set("since", new Date(from).toISOString());
    query.set("until", new Date(from + DAY).toISOString());
  }
  return `/v1/operations/history?${query}`;
}

export function logKind(type: string): string {
  return type.includes("cultivation") ? L("재배", "Growing")
    : type.includes("control") ? L("설비", "Equipment")
    : type.includes("advisor") ? L("AI 상담", "AI advice")
    : type.includes("camera") ? L("카메라", "Camera")
    : L("운영", "Operations");
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
/** What a record of any other kind says it was. Empty when its type says no more than its kind. */
function other(type: string, d: Record<string, unknown>): string {
  if (type.includes("cultivation")) {
    return type.includes("correct") ? L("입력 정정", "Entry corrected")
      : type.includes("harvest") ? L("수확", "Harvest")
      : /discard|clos/.test(type) ? L("재배 종료", "Cycle ended")
      : type.includes("observ") ? L("자람 정도", "Growth record")
      : L("재배 회차", "Growing cycle");
  }
  if (type.includes("advisor")) {
    const asked = ({ knowledge: L("재배 방법", "growing"), live_status: L("현재 상태", "present state"), control_request: L("설비 조절", "a change") } as Record<string, string>)[text(d.advisor_intent)];
    return [asked && L(`${asked} 질문`, `Asked about ${asked}`), d.control_draft_created === true && L("조정안 만듦", "change drafted")].filter(Boolean).join(", ");
  }
  if (type.includes("camera")) return L("영상 질문", "Asked about a view") + (d.decision === "answer" ? L("에 답함", ", answered") : d.decision === "abstain" ? L(", 판단 보류", ", undecided") : "");
  return type.includes("handoff") ? L("현장 점검 인계", "Handed over for a check")
    : type.includes("recovery_resolved") ? L("회복 확인", "Recovery confirmed")
    : type.includes("scenario") ? L("운영 조건 변경", "Conditions changed")
    : "";
}

export type LogLine = { id: string; at: string; kind: string; what: string; note: string };

/**
 * The records as lines, newest first. A change of equipment is written down
 * several times on its way (drafted, sent, applied); it is one line here, with
 * how far it got, at the time of its last record.
 */
export function logLines(events: readonly LogEvent[], zoneLabel: (id: string) => string): LogLine[] {
  const changes = new Map<string, LogEvent[]>();
  for (const e of events) {
    const id = text(e.details.proposal_id);
    if (id && e.event_type.includes("control")) changes.set(id, [...(changes.get(id) ?? []), e]);
  }
  const done = new Set<string>();
  return events.flatMap((e): LogLine[] => {
    const note = text(e.details.note) || text(e.details.rationale);
    const line = { id: e.id, at: e.created_at, kind: logKind(e.event_type), note };
    const id = text(e.details.proposal_id);
    const steps = changes.get(id);
    if (!id || !steps) return [{ ...line, what: other(e.event_type, e.details) }];
    if (done.has(id)) return [];
    done.add(id);
    const say = (key: string) => steps.map((s) => s.details[key]).find((v) => v !== undefined && v !== null);
    const target = text(say("preview_device_id") ?? say("target"));
    const zone = text(say("zone_id"));
    const types = steps.map((s) => s.event_type).join(" ");
    const got = types.includes("reject") ? L("허용 안 함", "declined")
      : types.includes("failed") ? L("적용 안 됨", "not applied")
      : say("verification_status") === "verified" ? L("적용 확인", "applied")
      : types.includes("approved") ? L("허용함", "allowed")
      : L("변경 내용 만듦", "drafted");
    const value = say("mcp_target_value") ?? say("value");
    const known = typeof value === "boolean" || typeof value === "number";
    const what = [zone && zoneLabel(zone), target && (known ? changeText(target, value) : machineName(target))].filter(Boolean).join(" ");
    return [{ ...line, what: [what, got].filter(Boolean).join(", ") }];
  });
}
