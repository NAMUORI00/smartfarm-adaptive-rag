import type { FarmId } from "../types";
import type { CameraFeed } from "../video-api";
import { feedTitle } from "./camera-feeds";
import { reducedMotion } from "./motion";
import { L } from "./i18n";
import { shortStamp } from "./time-format";
import { verdictOf } from "./console/camera-model";
import { Clip, ExamplePlate, StateWord } from "./console/camera-parts";
import "./console/camera.css";

/** The camera that watches the bed in the open panel: what it sent last and the AI's one line, a press away from its own screen. */
export function BedCamera({ farmId, feed, onOpen }: { farmId: FarmId; feed: CameraFeed; onOpen: () => void }) {
  const verdict = verdictOf(feed), latest = feed.latest;
  return (
    <button type="button" className="con-camera-bed" onClick={onOpen} title={L("카메라 화면 보기", "Open the camera")}>
      <span className="con-camera-pic">
        <Clip farmId={farmId} path={latest?.video_url ?? null} playing={verdict.state !== "none" && !reducedMotion()} />
        {feed.synthetic && <span className="con-camera-plates"><ExamplePlate /></span>}
      </span>
      <span className="con-camera-about">
        <strong>{feedTitle(feed)}</strong>
        <StateWord state={verdict.state} word={verdict.word} />
        <span className="con-camera-text">{verdict.text}</span>
        {latest && <span className="con-camera-when"><span><time dateTime={latest.recorded_at}>{shortStamp(latest.recorded_at)}</time> {L("녹화", "recorded")}</span></span>}
      </span>
    </button>
  );
}
