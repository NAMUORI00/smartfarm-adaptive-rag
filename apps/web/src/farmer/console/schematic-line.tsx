import type { ReactNode } from "react";
import { FarmIcon } from "../FarmIcon";
import { L } from "../i18n";
import { RangeRule } from "./Readouts";
import type { Reading } from "./readings";
import { drainGap } from "./schematic";
import type { DeviceView, TagView } from "./schematic";
import type { TagId } from "./schematic-geometry";

/**
 * The nutrient line on a phone: the same stops the wide drawing sets along its
 * pipes, written down the side of one pipe in the order the water meets them.
 */
export function NutrientLine({ zoneName, views, tags, readings, flows, connected, selected, onDevice, onReading }: {
  zoneName: string; views: DeviceView[]; tags: Partial<Record<TagId, TagView>>; readings: Partial<Record<TagId, Reading>>;
  flows: boolean; connected: boolean; selected: string | null; onDevice: (view: DeviceView) => void; onReading: (key: string) => void;
}) {
  const value = (id: TagId) => {
    const t = tags[id];
    if (!t) return null;
    const check = t.state === "suspect" || t.state === "low" || t.state === "high";
    return (
      <button key={id} type="button" className={`con-equipment-stop ${check ? "is-check" : ""}`} data-item={id} onClick={() => onReading(t.key)}>
        <span>{t.name}</span>
        <span className="con-equipment-reading"><b>{t.value}</b>{t.unit && <small>{t.unit}</small>}</span>
        <span className="con-equipment-against">{t.foot === "rule" && readings[id] ? <RangeRule reading={readings[id]!} /> : t.foot && t.foot !== "rule" ? t.foot.text : null}</span>
      </button>
    );
  };
  const device = (target: string) => {
    const v = views.find((d) => d.target === target);
    return v && (
      <button key={target} type="button" className={`con-equipment-stop is-device ${v.check ? "is-check" : ""}`} data-device={v.key} aria-pressed={selected === v.key} onClick={() => onDevice(v)}>
        <span>{v.name}{v.manual && <em> {L("수동", "Manual")}</em>}</span>
        <span className="con-equipment-reading"><b>{v.state}</b></span>
        <FarmIcon name="chevron" />
      </button>
    );
  };
  const ec = drainGap(readings.supplyEc?.metric, readings.drainEc?.metric), ph = drainGap(readings.supplyPh?.metric, readings.drainPh?.metric);
  const gap = (name: string, g: ReturnType<typeof drainGap>, unit: string) => g && <span key={name}>{name} {g === "hold" ? <b className="is-check">{L("계산 보류", "On hold")}</b> : <><b>{g.text}</b>{unit && <small> {unit}</small>}</>}</span>;
  const stop = (mark: "tank" | "machine" | "tap" | "bed" | "end", ...inside: ReactNode[]) => inside.some(Boolean) && <li className={`is-${mark}`}>{inside}</li>;
  return (
    <section className={`con-equipment-line ${flows ? "is-flowing" : ""} ${connected ? "" : "is-stale"}`} aria-labelledby="con-equipment-line">
      <h3 className="con-sub" id="con-equipment-line">{L(`${zoneName} 양액 계통`, `${zoneName} nutrient line`)}<small>{flows ? L("물이 흐르는 중", "Water flowing") : L("물이 흐르는 순서", "In the order the water flows")}</small></h3>
      <ol>
        {stop("tank", value("tank"))}
        {stop("machine", device("irrigation_pump"), value("current"))}
        {stop("tap", value("pressure"), value("flow"))}
        {stop("tap", value("supplyEc"), value("supplyPh"))}
        {stop("machine", device("root_zone_chiller"))}
        {stop("bed", value("root"), value("moisture"))}
        {stop("end", value("drainEc"), value("drainPh"), (ec || ph) && <p key="gap" className="con-equipment-diff"><span>{L("배액에서 공급을 뺀 값", "Drain minus supply")}</span>{gap("EC", ec, "dS/m")}{gap("pH", ph, "")}</p>)}
      </ol>
    </section>
  );
}
