import { getLang } from "../i18n";
import { labelWidth } from "./plan-geometry";

const NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const january = (month: string) => month.endsWith("-01");

/** The months under a chart of bars, one band each: named where there is room, those with something in them first, then each January, then the rest at even steps. */
export function MonthAxis({ months, on, left, band, width, y }: { months: readonly string[]; /** Whether a month has a bar. */ on: (i: number) => boolean; left: number; band: number; width: number; /** The base line. */ y: number }) {
  const nameOf = (i: number) => (getLang() === "en" ? NAMES[Number(months[i].slice(5)) - 1] : `${Number(months[i].slice(5))}월`);
  const centre = (i: number) => left + band * i + band / 2, all = months.map((_, i) => i), step = Math.max(1, Math.ceil(38 / band)), named = new Set<number>();
  for (const i of [...all.filter(on), ...all.filter((i) => january(months[i])), ...all.filter((i) => i % step === 0)]) {
    if ([...named].every((j) => Math.abs(centre(i) - centre(j)) >= (labelWidth(nameOf(i), 13) + labelWidth(nameOf(j), 13)) / 2 + 5)) named.add(i);
  }
  const years = all.filter((i) => january(months[i]) || (i === 0 && !months.slice(1).some((m, j) => january(m) && centre(j + 1) - centre(0) < 38)));
  return (
    <>
      {all.map((i) => {
        const x = Math.round(left + band * i);
        return (
          <g key={months[i]}>
            {i > 0 && january(months[i]) && <line x1={x + 0.5} x2={x + 0.5} y1={y + 22} y2={y + 37} className="con-fc-base" />}
            {named.has(i) && <text x={Math.min(centre(i), width - labelWidth(nameOf(i), 13) * 0.53 - 1)} y={y + 17} textAnchor="middle" className={on(i) ? "is-on" : undefined}>{nameOf(i)}</text>}
            {years.includes(i) && <text x={i ? x + 6 : centre(i)} y={y + 34} textAnchor={i ? "start" : "middle"} className="is-year">{months[i].slice(0, 4)}</text>}
          </g>
        );
      })}
    </>
  );
}
