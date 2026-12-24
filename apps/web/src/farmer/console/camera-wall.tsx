import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import type { FarmId } from "../../types";
import { L } from "../i18n";
import { shortStamp } from "../time-format";
import { segmentStill, wallColumns } from "./camera-model";
import type { CameraItem } from "./camera-model";
import { Clip, ExamplePlate, StateWord, Still } from "./camera-parts";

/**
 * Every camera at once, as the wall of a control room: each keeps its place,
 * plays what it sent last, and carries one line under the picture saying which
 * camera, when, and what the AI last saw. Pressing one opens it alone.
 */
export function CameraWall({ farmId, items, playing, stale, readOn, onOpen }: {
  farmId: FarmId;
  items: CameraItem[];
  playing: boolean;
  /** The list stopped arriving: the pictures stand still and are old. */
  stale: boolean;
  /** The day the example stills were read, where no camera is set up. */
  readOn: string;
  onOpen: (id: string) => void;
}) {
  // Where motion is unwanted nothing has played yet: each stands at the middle of its recording, not at its first frame.
  const [played, setPlayed] = useState(playing);
  useEffect(() => { if (playing) setPlayed(true); }, [playing]);
  return (
    <ul className={`con-camera-wall ${stale ? "is-stale" : ""}`} style={{ "--across": wallColumns(items.length) } as CSSProperties} aria-label={L("모든 카메라", "All cameras")}>
      {items.map((item) => {
        const latest = item.feed?.latest ?? null, off = item.verdict.state === "none";
        return (
          <li key={item.id}>
            <button type="button" className="con-camera-tile" data-camera={item.id} title={item.verdict.text} onClick={() => onOpen(item.id)}>
              <span className={`con-camera-pic ${off ? "is-off" : ""}`}>
                {!item.feed ? <Still farmId={farmId} path={item.example?.image ?? null} />
                  : off ? <Still farmId={farmId} path={segmentStill(latest)} clip={latest?.video_url} />
                  : <Clip farmId={farmId} path={latest?.video_url ?? null} playing={playing && !stale} at={played || !latest ? null : latest.duration_seconds / 2} />}
                {item.synthetic && <span className="con-camera-plates"><ExamplePlate still={!item.feed} /></span>}
              </span>
              <span className="con-camera-strip">
                <strong>{item.name}</strong>
                <span className="con-camera-when">
                  {item.where && <span>{item.where}</span>}
                  {latest ? <span><time dateTime={latest.recorded_at}>{shortStamp(latest.recorded_at)}</time> {off ? L("마지막 녹화", "last recorded") : L("녹화", "recorded")}</span>
                    : !item.feed && <span>{L(`${readOn} 판독`, `Read ${readOn}`)}</span>}
                </span>
                <StateWord state={item.verdict.state} word={item.verdict.word} />
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
