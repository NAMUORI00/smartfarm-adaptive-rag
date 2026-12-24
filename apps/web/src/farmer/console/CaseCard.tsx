import "./log-case.css";
import { useState } from "react";
import { getOperationCaseCsv } from "../../api";
import { groupOperationCaseEvidence } from "../../operation-cases";
import type { FarmId, OperationCase } from "../../types";
import { FarmIcon } from "../FarmIcon";
import { backendText, L, place } from "../i18n";
import { evidenceTitle } from "../readable-excerpt";
import { shortStamp } from "../time-format";
import { fileName, saveFile } from "./book-csv";
import { incidentName, incidentState, incidentSteps, metricName, readAlertId, sinceText } from "./incidents";
import type { Incident, IncidentStep } from "./incidents";
import { joinCsv } from "./log-detail";
import { changeText } from "./log-words";

/** Detection to recovery on one line: a firm rule over what has happened, a thin one over what has not. */
export function StepLine({ steps }: { steps: IncidentStep[] }) {
  return (
    <ol className="con-case-steps" aria-label={L("처리 단계", "Steps")}>
      {steps.map((s) => (
        <li key={s.id} className={s.done ? "is-done" : undefined}>
          <b>{s.label}</b>
          {s.at && <time dateTime={s.at}>{shortStamp(s.at)}</time>}
          {s.text && <span>{s.text}</span>}
        </li>
      ))}
    </ol>
  );
}

/**
 * "확인함". Once pressed it stays where it was, no narrower than before, and
 * says what it did: the second press of a double click must not land on the
 * button beside it, and the focus is not lost with the button.
 */
export function SeenButton({ busy, seen, disabled = false, onSeen }: { busy: boolean; seen: boolean; disabled?: boolean; onSeen: () => void }) {
  const [width, setWidth] = useState<number>();
  const idle = !busy && !seen;
  return (
    <button type="button" className="con-btn con-case-seen" disabled={disabled && idle} aria-disabled={!idle || undefined} style={{ minWidth: width }} onClick={(e) => { if (!idle) return; setWidth(e.currentTarget.offsetWidth); onSeen(); }}>
      {seen && <FarmIcon name="check" />}{busy ? L("기록 중", "Saving") : seen ? L("확인함", "Seen") : L("확인함", "Mark as seen")}
    </button>
  );
}

/** The farm's own file of an alert's handling, one for all the alerts named. What went wrong is said beside the button. */
export function CaseFile({ farmId, cases }: { farmId: FarmId; cases: OperationCase[] }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "failed">("idle"), [why, setWhy] = useState("");
  if (!cases.length) return null;
  async function save() {
    setState("busy");
    try {
      const files = await Promise.all(cases.map((c) => getOperationCaseCsv(farmId, c.incidentId)));
      const zone = cases[0].zoneId?.match(/^zone-(\w)$/)?.[1].toUpperCase();
      saveFile(fileName([L("경보", "alert"), zone && place(`${zone}구역`), metricName(readAlertId(cases[0].alertId).metric)], cases[0].openedAt), joinCsv(files));
      setState("done");
    } catch (e) { setWhy(e instanceof Error ? backendText(e.message) : ""); setState("failed"); }
  }
  return (
    <div className="con-case-file">
      <button type="button" className="con-btn" disabled={state === "busy"} onClick={() => void save()}><FarmIcon name="download" />{state === "busy" ? L("저장하는 중", "Saving") : L("처리 기록 CSV 저장", "Save the handling record as CSV")}</button>
      <span role="status">{state === "failed" ? `${L("저장하지 못했습니다.", "Could not save it.")} ${why || L("연결을 확인하고 다시 누르세요.", "Check the connection and press again.")}` : state === "done" ? L("저장했습니다.", "Saved.") : ""}</span>
    </div>
  );
}

/** What each entry of the handling record is, in the farm's words; the action's own words where one was taken. */
function entryText(record: OperationCase, item: OperationCase["timeline"][number]): string {
  const action = record.actions.find((a) => item.id.includes(a.proposalId));
  const change = action ? changeText(action.target, action.requestedValue) : "";
  switch (item.stage) {
    case "detected": return L("경보 감지", "Alert detected");
    case "acknowledged": return L("확인함", "Marked as seen");
    case "evidence": return L("근거 모음", "Evidence gathered");
    case "proposed": return change ? L(`${change} 제안`, `Proposed: ${change}`) : L("변경 제안", "Change proposed");
    case "decision": return action?.status === "rejected" ? L("작업자 거절", "Rejected by the operator") : L("작업자 허용", "Allowed by the operator");
    case "executed": return change ? L(`${change} 실행`, `Sent: ${change}`) : L("변경 실행", "Change sent");
    case "verified": return L("변경 결과 확인", "Result checked");
    case "resolved": return L("경보 해소", "Alert cleared");
    case "handoff": return L("현장 점검 필요", "On-site check needed");
  }
}

/** One fault's handling, small enough for the column beside the plan. */
export function CaseCard({ incident, farmId }: { incident: Incident; farmId: FarmId }) {
  const state = incidentState(incident);
  const cases = incident.alerts.flatMap((a) => a.case ?? []);
  const evidence = groupOperationCaseEvidence(cases.flatMap((c) => c.evidence));
  const entries = cases.flatMap((c) => c.timeline.map((item) => ({ item, text: entryText(c, item) })))
    .sort((a, b) => (Date.parse(a.item.occurredAt ?? "") || 0) - (Date.parse(b.item.occurredAt ?? "") || 0))
    // Two rules set off by one fault record the same step at the same moment.
    .filter((e, i, all) => all.findIndex((x) => x.text === e.text && shortStamp(x.item.occurredAt) === shortStamp(e.item.occurredAt)) === i);
  return (
    <article className="con-case">
      <header>
        <h4>{incidentName(incident)}</h4>
        <span className={`con-case-state is-${state.tone}`}>{state.word}</span>
      </header>
      <p className="con-case-since">{sinceText(incident)}</p>
      <StepLine steps={incidentSteps(incident)} />
      <details>
        <summary>{L("처리 과정과 근거", "Handling and evidence")}<FarmIcon name="chevron" /></summary>
        {incident.open && incident.alerts.filter((a) => a.open).map((a) => <p key={a.occurrenceId}>{backendText(a.text)}</p>)}
        <ol className="con-case-entries">
          {entries.map(({ item, text }) => <li key={item.id}><time dateTime={item.occurredAt ?? undefined}>{shortStamp(item.occurredAt)}</time><span>{text}</span></li>)}
        </ol>
        <EvidenceList groups={evidence} />
        <CaseFile farmId={farmId} cases={cases} />
      </details>
    </article>
  );
}

/** What the handling rested on: how many readings, and the guides by name. */
export function EvidenceList({ groups, onOpen }: { groups: ReturnType<typeof groupOperationCaseEvidence>; onOpen?: (documentId: string) => void }) {
  if (!groups.length) return null;
  const readings = groups.filter((g) => g.representative.kind === "operation").reduce((n, g) => n + g.items.length, 0);
  const guides = groups.filter((g) => g.representative.kind === "document").map((g) => g.representative);
  return (
    <ul className="con-case-evidence">
      {readings > 0 && <li><span>{L(`그때의 측정값과 경보, 모두 ${readings}건`, `Readings and alerts of that time, ${readings} in all`)}</span></li>}
      {guides.map((g) => (
        <li key={g.sourceId}>
          {onOpen ? <button type="button" className="con-link" onClick={() => onOpen(g.sourceId)}>{evidenceTitle(g.title)}</button>
            : g.sourceUrl ? <a href={g.sourceUrl} target="_blank" rel="noreferrer">{evidenceTitle(g.title)}<FarmIcon name="external" /></a>
            : <span>{evidenceTitle(g.title)}</span>}
        </li>
      ))}
    </ul>
  );
}
