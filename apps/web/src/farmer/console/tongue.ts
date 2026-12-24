import { getLang } from "../i18n.ts";

/** An English word as it stands in a title, not an address, a code or an abbreviation. */
const WORD = /^[("'‘“]*[A-Za-z][A-Za-z()-]*[a-z]{2}[)-]*[.,:;?!'’”)]*$/;
const many = (text: string, letters: RegExp) => text.match(letters)?.length ?? 0;

/**
 * The language a title or a passage is to be read out in, where it is not the
 * screen's own. The library keeps guides in Korean, English and Japanese, and
 * a screen reader told nothing reads all of them with one voice.
 */
export function tongueOf(text: string | null | undefined): "ko" | "en" | "ja" | undefined {
  if (!text) return undefined;
  const hangul = many(text, /[가-힣]/g), kana = many(text, /[ぁ-ヿ]/g);
  const own = kana && kana + many(text, /[一-鿿]/g) > hangul ? "ja" : hangul ? "ko" : text.split(/\s+/).some((w) => WORD.test(w)) ? "en" : undefined;
  return own === getLang() ? undefined : own;
}

/** Mostly Korean, so it is to be read out as Korean on the English screen; a Korean title in an English sentence is not. */
export function isKorean(text: string): boolean {
  const hangul = many(text, /[가-힣]/g);
  return hangul > 0 && hangul * 2 > many(text, /[A-Za-z]/g);
}

/** `lang` for a passage the screen did not write itself, which may name a guide of another language inside it: that of most of it. */
export function foreign(text: string): ReturnType<typeof tongueOf> {
  const own = tongueOf(text);
  return own === "ko" && !isKorean(text) ? undefined : own;
}
