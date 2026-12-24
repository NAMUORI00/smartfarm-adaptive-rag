import type { PhotoCheck } from "../assist-api";
import { getLang, L } from "../i18n.ts";

/** The words of the photo check: what cannot be sent, what the server turned down, and the question that follows a result. */

export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
/** The server's limit for one photo. */
const LIMIT = 6 * 1024 * 1024;
const wrongType = () => L("JPG, PNG, WEBP 사진만 확인할 수 있습니다.", "Only JPG, PNG or WEBP photos can be checked.");
const tooLarge = () => L("사진이 너무 큽니다. 6MB 이하 사진을 골라 주세요.", "The photo is too large. Choose one under 6 MB.");

/** Why a chosen file is not worth sending; null when it can go. */
export function photoFault(file: Pick<File, "type" | "size">): string | null {
  if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) return wrongType();
  // A larger photo is made smaller before it leaves; one this size is not a photo of a leaf.
  return file.size > LIMIT * 8 ? tooLarge() : null;
}

/** What the server said when it turned a photo down, in the screen's language. */
export function photoRefusal(error: unknown): string {
  const status = (error as { status?: number } | null)?.status;
  const detail = error instanceof Error ? error.message : "";
  if (getLang() === "ko" && /[가-힣]/.test(detail)) return detail;
  if (status === 403) return detail || L("이 화면에서는 사진을 보낼 수 없습니다.", "Photos cannot be sent from here.");
  if (status === 409) return L("설정에서 '농장 전용 자료도 AI로 요약'을 켜야 합니다.", "Turn on 'Let the AI read farm-only records' in settings first.");
  if (status === 413) return tooLarge();
  if (status === 422) return /JPG/.test(detail) ? wrongType() : L("사진과 대상 베드를 확인해 주세요.", "Check the photo and the bed it is for.");
  if (status === 502) return L("사진 확인 AI에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.", "Could not reach the photo-check AI. Try again shortly.");
  if (status === 503) return L("사진을 확인할 AI가 설정되지 않았습니다.", "No AI is set up for photo checks.");
  return L("사진을 확인하지 못했습니다. 잠시 뒤 다시 시도하세요.", "Could not check the photo. Try again shortly.");
}

/** A short question the advisor can search ("고추냉이 잎 황변 원인"); long findings find no guide passages. Null when nothing was seen. */
export function photoQuestion(result: Pick<PhotoCheck, "findings" | "symptoms">): string | null {
  if (!result.findings.length) return null;
  return result.symptoms?.length
    ? `고추냉이 잎 ${result.symptoms.join(" ")} 원인`
    : `고추냉이 ${result.findings.slice(0, 2).map((f) => f.text.replace(/[.\s]+$/, "")).join(", ")} 원인과 확인 방법`;
}

export const confidenceWord = (confidence: number) => L(`확신도 ${Math.round(confidence * 100)}%`, `confidence ${Math.round(confidence * 100)}%`);
