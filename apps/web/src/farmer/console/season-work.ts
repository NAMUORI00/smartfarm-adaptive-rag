import { L } from "../i18n.ts";
import { monthOf } from "./crop-forecast.ts";

/**
 * Work that belongs to a time of year and moves how much is harvested, each
 * with the sentence of the official guide it comes from. The guide is about
 * wasabi, so nothing is said for another crop. It is the guide's calendar, not
 * a job list: which bed needs it is for the farmer to see.
 */
export type SeasonWork = {
  id: string;
  /** Months it is done in, 1 to 12. */
  months: readonly number[];
  /** Only where this part is grown. */
  part?: "근경" | "잎";
  title: () => string;
  why: () => string;
  source: { document: string; page: number; quote: string };
};

const page = (n: number, quote: string) => ({ document: `official_agronomy_kr_a3be9a6d903a_p${n}_${n}`, page: n, quote });

export const SEASON_WORK: readonly SeasonWork[] = [
  {
    id: "stalk", months: [12, 1, 2, 3, 4], part: "근경",
    title: () => L("꽃대는 보이는 대로 따기", "Take off flower stalks as they show"),
    why: () => L("꽃대는 12월 초부터 올라옵니다. 봄에 딴 곳에서 근경 수확량이 15~50% 늘었다는 기록이 있습니다.", "They start to rise in early December. Where they were taken off in spring, the rhizome harvest is reported 15 to 50% larger."),
    source: page(38, "봄철에 화경 제거로 근경수량이 15~50% 정도 증수되었다고 한다."),
  },
  {
    id: "frost", months: [12, 1, 2],
    title: () => L("근경이 얼지 않게 밤 온도 보기", "Watch the night temperature so that rhizomes do not freeze"),
    why: () => L("영하 3°C까지는 견디지만, 근경이 한번 얼면 거의 회복하지 못합니다.", "The plant stands -3°C, but a rhizome that has frozen hardly ever recovers."),
    source: page(38, "추위에는 비교적 강해 -3℃까지는 잘 견디나 그 이하에서는 동해를 받는다."),
  },
  {
    id: "plant", months: [3, 4],
    title: () => L("새로 심기", "Planting"),
    why: () => L("이른 봄에 심어 이듬해 여름이 오기 전에 거두면 여름을 한 번만 넘깁니다.", "Planted in early spring and harvested before the next summer, a crop goes through one summer only."),
    source: page(37, "보통 3~4월경에 본밭에 심는데, 가을에 파종하고 묘를 길러 이른 봄에 정식하여 그 다음해 여름철이 오기 전에 수확하는 작형이 여름을 한 번만 넘길 수 있어 좋다."),
  },
  {
    id: "petiole", months: [5, 10],
    title: () => L("잎자루 거두기 좋은 때", "The best time to harvest petioles"),
    why: () => L("한 해 가운데 가장 왕성하게 자라는 때가 5월과 10월입니다.", "May and October are when the plant grows most strongly."),
    source: page(42, "잎자루는 생육이 가장 왕성할 때인 5월과 10월에 수확하며"),
  },
  {
    id: "shade", months: [4, 5, 6, 7, 8, 9, 10],
    title: () => L("차광 맞추기", "Set the shade"),
    why: () => L("봄과 가을에는 50%, 여름에는 70%를 가립니다. 25°C가 넘으면 더위로 상합니다.", "Half in spring and autumn, 70% in summer. Above 25°C the plant suffers from heat."),
    source: page(38, "인공차광을 해야 할 시기인 봄과 가을에는 50%, 여름철에는 70%, 겨울에는 차광하지 않는다."),
  },
  {
    id: "rot", months: [6, 7, 8],
    title: () => L("무름병 든 포기 바로 빼기", "Take out plants with soft rot at once"),
    why: () => L("6월부터 늘어 7~8월에 가장 심합니다. 약으로 막기 어려워 병든 포기를 빼는 것이 먼저입니다.", "It spreads from June and is worst in July and August. Chemicals do little, so removing sick plants comes first."),
    source: page(39, "6월에는 일조가 강해져 기온이 상승함에 따라 발병이 증가하고 7~8월에 가장 심하게 발생한다."),
  },
  {
    id: "unshade", months: [11, 12, 1, 2],
    title: () => L("낮에는 차광 걷기", "Leave the shade open by day"),
    why: () => L("겨울에는 차광하지 않습니다.", "No shade is needed in winter."),
    source: page(38, "인공차광을 해야 할 시기인 봄과 가을에는 50%, 여름철에는 70%, 겨울에는 차광하지 않는다."),
  },
];

/** This month's work, and the first that begins in a month to come. */
export function seasonWork(crops: readonly string[], parts: readonly string[], now = Date.now()): { now: SeasonWork[]; next: { month: number; work: SeasonWork } | null } {
  if (!crops.some((c) => /고추냉이|와사비|wasabi/i.test(c))) return { now: [], next: null };
  const month = Number(monthOf(now).slice(5)), grown = SEASON_WORK.filter((w) => !w.part || parts.some((p) => p.includes(w.part!)));
  const here = grown.filter((w) => w.months.includes(month));
  for (let i = 1; i <= 6; i++) {
    const m = ((month - 1 + i) % 12) + 1, before = m === 1 ? 12 : m - 1;
    const work = grown.find((w) => w.months.includes(m) && !w.months.includes(before) && !here.includes(w));
    if (work) return { now: here, next: { month: m, work } };
  }
  return { now: here, next: null };
}
