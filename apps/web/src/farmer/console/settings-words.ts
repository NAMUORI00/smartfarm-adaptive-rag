import type { DashboardSnapshot } from "../../types.ts";
import type { CameraFeedList } from "../../video-api.ts";
import { L } from "../i18n.ts";
import { stamp } from "../time-format.ts";
import { lastRecorded, listTrouble } from "./camera-model.ts";
import { unreadText } from "./record-state.ts";
import type { ReadState } from "./record-state.ts";

/** Where the values on the screen come from, in plain words, for the settings. */
export function sourceText(from: Pick<DashboardSnapshot, "inputMode" | "dataOrigin"> | null): string {
  if (!from) return L("아직 받은 값이 없습니다.", "No values received yet.");
  if (from.dataOrigin === "fixture_fallback") return L("서버에서 받지 못해 미리 담아 둔 값을 보입니다.", "The server did not answer, so stored values are shown.");
  switch (from.inputMode) {
    case "live": return L("현장의 센서와 설비에서 받습니다.", "Received from the sensors and equipment on site.");
    case "replay": return L("전에 기록한 값을 다시 보입니다.", "Values recorded earlier are played back.");
    case "demo": return L("시연용으로 만든 값입니다.", "Values made for demonstration.");
    case "mixed": return L("현장에서 받은 값과 시연용 값이 섞여 있습니다.", "A mix of values from the site and values made for demonstration.");
    default: return L("값의 출처를 받지 못했습니다.", "Where the values come from was not received.");
  }
}

/** How the cameras are heard: as the camera screen says it, so a list that stopped coming is never called received. */
export function camerasText({ list, error }: { list: CameraFeedList | null; error: string }, registered: string): string {
  const all = list?.enabled ? list.cameras : [], n = all.length;
  if (error && !(error.includes("(404)") && !n)) {
    const at = lastRecorded(all);
    if (!n) return listTrouble(error, "cameras");
    return `${L("새 영상을 받지 못했습니다.", "No new video arrived.")}${at ? ` ${L(`${stamp(at)}까지의 녹화입니다.`, `Recordings up to ${stamp(at)}.`)}` : ""}`;
  }
  if (!list && !error) return L("카메라를 불러오는 중입니다.", "Loading the cameras.");
  if (!list || !n) return registered;
  const up = all.filter((c) => c.state !== "no_signal").length;
  if (!list.receiving) return L(`카메라 ${n}대의 녹화를 받지 않고 있습니다.`, `Not receiving from the ${n} ${n === 1 ? "camera" : "cameras"}.`);
  return up === n ? L(`카메라 ${n}대에서 받는 중입니다.`, `Receiving from ${n} ${n === 1 ? "camera" : "cameras"}.`) : L(`카메라 ${n}대 중 ${up}대에서 받는 중입니다.`, `Receiving from ${up} of ${n} cameras.`);
}

/** The same for the cameras' records. */
export function cameraRecordsText({ events, read, old, off }: { events: readonly unknown[]; read: ReadState; old: boolean; off: boolean }): string {
  const n = events.length;
  if (off) return "";
  if (read !== "ready") return unreadText("camera", read);
  if (old) return L(`새 카메라 기록을 받지 못했습니다. 앞서 받은 기록은 ${n}건입니다.`, `No new camera records arrived. ${n} ${n === 1 ? "was" : "were"} received before.`);
  return L(`카메라 기록 ${n}건을 받았습니다.`, `${n} camera ${n === 1 ? "record" : "records"} received.`);
}
