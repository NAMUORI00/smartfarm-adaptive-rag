import { L } from "../i18n.ts";

/**
 * What the reply to something that was sent says about it. Only a plain "no"
 * means that nothing was done. 408 is a wait given up on: what was sent may
 * still be carried out. 429 never took it, and it can be sent again later.
 */
export function replyKind(e: unknown): "refused" | "busy" | "unknown" {
  const status = (e as { status?: number } | null)?.status ?? 0;
  return status === 429 ? "busy" : status >= 400 && status < 500 && status !== 408 ? "refused" : "unknown";
}
export const busyText = () => L("요청이 많아 받지 않았습니다. 잠시 뒤 다시 하세요.", "Too many requests, so this one was not taken. Try again shortly.");
