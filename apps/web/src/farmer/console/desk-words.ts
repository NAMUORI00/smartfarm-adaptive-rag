import { backendText, getLang, L } from "../i18n";

/**
 * Why the library or the farm's operation did not take a change, in the
 * reader's language: the server's own words, or what backendText calls no
 * reply at all. Words that cannot be said in it are not shown half-foreign.
 */
export function whyNot(reason: unknown): string {
  const said = backendText(reason instanceof Error ? reason.message : String(reason));
  return /[가-힣]/.test(said) === (getLang() === "ko") ? said : L("서버가 받아들이지 않았습니다.", "The farm's server did not accept it.");
}
