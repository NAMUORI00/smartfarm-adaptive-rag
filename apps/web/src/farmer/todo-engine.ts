/**
 * "재배실 온도 센서 건전성 경보" → "재배실 온도 센서 확인". Alert titles are
 * written for operators; the first screen needs the place and the thing to
 * check, nothing more.
 */
export function shortAlertTitle(title: string): string {
  return title
    .replace(/\s*경보$/, "")
    .replace(/센서\s*건전성/, "센서 확인")
    .replace(/\s+/g, " ")
    .trim();
}
