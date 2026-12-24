import { FarmIcon } from "../FarmIcon";
import type { IconName } from "../FarmIcon";
import type { LogRow } from "./log-rows";
import { L } from "../i18n";
import { shortStamp, stamp } from "../time-format";

const KIND: Record<LogRow["kind"], { icon: IconName; ko: string; en: string }> = {
  alert: { icon: "warning", ko: "경보", en: "Alert" },
  control: { icon: "controls", ko: "설비", en: "Equipment" },
  crop: { icon: "crop", ko: "재배", en: "Crop" },
  ai: { icon: "advisor", ko: "AI 상담", en: "AI advice" },
  camera: { icon: "camera", ko: "카메라", en: "Camera" },
};
export const kindWord = (kind: LogRow["kind"]) => L(KIND[kind].ko, KIND[kind].en);
export const kindIcon = (kind: LogRow["kind"]) => KIND[kind].icon;

/**
 * The event list a control room keeps at the foot of its first screen: what
 * stands open first, then the latest. Each line opens the record it came from.
 * While the records are on their way the lines keep their places.
 */
export function RecentEvents({ rows, count, state = "ready", missing = false, onOpen, onAll }: { rows: LogRow[]; count: number; /** Whether the farm's records were read: "none" is said only when they were. */ state?: "loading" | "ready" | "failed"; /** One of the lists behind the rows did not come. */ missing?: boolean; onOpen: (row: LogRow) => void; onAll: () => void }) {
  const open = rows.filter((r) => r.kind === "alert" && (r.tone === "danger" || r.tone === "attention"));
  const list = [...open.slice(0, Math.max(1, count - 2)), ...rows.filter((r) => !open.includes(r))].slice(0, count);
  const loading = state === "loading";
  return (
    <section className="con-events" aria-label={L("최근 기록", "Recent records")} aria-busy={loading}>
      <header>
        <h2>{L("최근 기록", "Recent records")}</h2>
        {!loading && missing && <span style={{ marginRight: "auto" }} role="status">{L("일부 기록 받지 못함", "Some records not received")}</span>}
        {loading ? <span role="status">{L("기록 받는 중", "Receiving records")}</span>
          : rows.length > 0 && <button type="button" className="con-link" onClick={onAll}>{L(`전체 ${rows.length}건`, `All ${rows.length}`)}</button>}
      </header>
      {!loading && list.length === 0 ? <p className="con-events-none">{state === "failed" || missing ? L("받은 기록이 없습니다.", "No records received.") : L("남은 기록이 없습니다.", "Nothing on record.")}</p> : (
        <ol>
          {list.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => onOpen(r)}>
                <time dateTime={r.at}>{r.dateOnly ? stamp(r.at).slice(5, 10) : shortStamp(r.at)}</time>
                <span className="con-events-kind"><FarmIcon name={kindIcon(r.kind)} />{kindWord(r.kind)}</span>
                <span className="con-events-where">{r.where}</span>
                <span className="con-events-text">{r.text}</span>
                <span className={`con-events-result is-${r.tone}`}>{r.result}</span>
              </button>
            </li>
          ))}
          {loading && Array.from({ length: Math.max(0, count - list.length) }, (_, i) => <li key={`blank-${i}`} className="is-blank" aria-hidden="true" />)}
        </ol>
      )}
    </section>
  );
}
