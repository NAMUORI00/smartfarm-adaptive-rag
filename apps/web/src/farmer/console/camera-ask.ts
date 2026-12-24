import { useSyncExternalStore } from "react";
import type { FarmId } from "../../types";
import { askCamera } from "../../video-api";
import { analyzeDemoCamera } from "../assist-api";
import type { LiveCameraAnswer } from "../assist-api";
import { cameraLabel } from "../demo-cameras";
import { getLang } from "../i18n";
import { locationOf } from "./camera-model";
import type { CameraItem } from "./camera-model";

/**
 * Questions put to a camera, answered by the AI now. An answer stays for the
 * page session and is the same wherever it is shown, so the question asked at
 * one camera is already answered where two cameras are set side by side.
 */
export type CameraReply = LiveCameraAnswer & { frame_url?: string; segment_id?: string; recorded_at?: string };
export type Asked = { status: "running" | "done" | "failed"; reply: CameraReply | null; at: string | null };

const asked = new Map<string, Asked>();
const listeners = new Set<() => void>();
let version = 0;
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const keyOf = (farmId: FarmId, item: CameraItem, question: string) => [farmId, item.feed ? "feed" : "still", item.id, getLang(), question].join("|");
function put(key: string, next: Asked) {
  asked.set(key, next);
  version += 1;
  listeners.forEach((l) => l());
}

export function useCameraAsk(farmId: FarmId, zoneLabel: (id?: string | null) => string) {
  useSyncExternalStore(subscribe, () => version);
  return {
    asked: (item: CameraItem, question: string): Asked | null => asked.get(keyOf(farmId, item, question)) ?? null,
    async ask(item: CameraItem, question: string) {
      const key = keyOf(farmId, item, question), lang = getLang();
      if (asked.get(key)?.status === "running") return;
      // While it is read again, the earlier answer stays on screen.
      put(key, { status: "running", reply: asked.get(key)?.reply ?? null, at: asked.get(key)?.at ?? null });
      const location = locationOf(item.example ? cameraLabel(item.example) : item.name, zoneLabel(item.zoneId));
      try {
        const reply = item.feed
          ? await askCamera(farmId, { camera_id: item.id, question, lang, location })
          : await analyzeDemoCamera(farmId, item.example!, question, lang, location);
        put(key, { status: "done", reply, at: new Date().toISOString() });
      } catch {
        put(key, { status: "failed", reply: null, at: new Date().toISOString() });
      }
    },
  };
}
export type CameraAsk = ReturnType<typeof useCameraAsk>;
