import { useEffect, useRef, useState } from "react";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import type { FarmId } from "../../types";
import { useMedia } from "../FeedMedia";
import { L } from "../i18n";
import { outlineAt } from "./camera-model";
import type { CameraState, SeenDay } from "./camera-model";

/**
 * The pieces every camera part is built from: the state mark, a stored frame
 * or a clip, the outline of what was seen, and the days a finding came back on.
 */

// A filled triangle, a tick, a tick in a box, a ring with a question, a crossed box, a clock: told apart without colour.
const MARKS: Record<CameraState, ReactNode> = {
  check: <><path d="M9 1.6 17 16H1Z" className="is-fill" /><path d="M9 6.8v4.2M9 13.2v.6" className="is-on" /></>,
  clear: <path d="m3 9.6 4 4L15.4 4.6" />,
  closed: <><path d="M2.2 2.2h13.6v13.6H2.2Z" /><path d="m5.4 9.4 2.6 2.6 4.8-5.4" /></>,
  held: <><circle cx="9" cy="9" r="7.2" /><path d="M6.9 7.1a2.2 2.2 0 1 1 3 2c-.6.3-.9.7-.9 1.3M9 12.6v.4" /></>,
  none: <path d="M2.2 2.2h13.6v13.6H2.2ZM5.6 5.6l6.8 6.8M12.4 5.6l-6.8 6.8" />,
  wait: <><circle cx="9" cy="9" r="7.2" /><path d="M9 5v4.3l2.8 1.6" /></>,
};
export function StateMark({ state }: { state: CameraState }) {
  return <svg className={`con-camera-mark is-${state}`} viewBox="0 0 18 18" width="18" height="18" aria-hidden="true" focusable="false">{MARKS[state]}</svg>;
}
/** The state as a mark and a word. A finding is called by its own name instead of "to check" over and over. */
export function StateWord({ state, word }: { state: CameraState; word: string }) {
  return <span className={`con-camera-state is-${state}`}><StateMark state={state} /><span>{word}</span></span>;
}

/** Where in this very frame the finding is. Never laid over another recording. The picture is shown whole, so the outline keeps to the part of the frame it fills: `ratio` is the picture's own width over its height. */
function BoxOutline({ box, ratio, state = "check", label }: { box: readonly number[] | null | undefined; ratio: number; state?: CameraState; label?: string }) {
  const at = outlineAt(box);
  if (!at || !box) return null;
  // The name goes inside the outline when there is no room above it, and ends with it on the right half of the picture.
  return <span className="con-camera-fit" style={{ "--ratio": ratio } as CSSProperties} aria-hidden="true"><span><span className={`con-camera-box is-${state} ${box[1] < 0.08 ? "is-inside" : ""} ${box[0] > 0.5 ? "is-right" : ""}`} style={at}>{label && <b>{label}</b>}</span></span></span>;
}

export function Blank({ busy = false, children }: { busy?: boolean; children: ReactNode }) {
  return <span className="con-camera-blank" aria-busy={busy || undefined}>{children}</span>;
}
/** A recording, looping without sound. While `playing` is false it holds still, at `at` seconds when given. */
export function Clip({ farmId, path, playing, at, onRatio }: { farmId: FarmId; path: string | null; playing: boolean; at?: number | null; /** Told the picture's width over its height once it is known. */ onRatio?: (ratio: number) => void }) {
  const { url, failed } = useMedia(farmId, path);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    if (playing) void el.play().catch(() => undefined);
    else {
      el.pause();
      if (typeof at === "number") el.currentTime = at;
    }
  }, [playing, url, at]);
  if (!url) return <Blank busy={!failed && !!path}>{failed ? L("영상을 받지 못함", "Video not loaded") : path ? L("영상 받는 중", "Loading video") : L("받은 영상 없음", "No video yet")}</Blank>;
  return <video ref={video} src={url} muted loop playsInline autoPlay={playing} preload="auto" aria-hidden="true" tabIndex={-1} onLoadedMetadata={onRatio && ((e) => onRatio(e.currentTarget.videoWidth / e.currentTarget.videoHeight))} />;
}

/**
 * A stored frame with the outline of what was seen in it. Where the frame was
 * not kept, the recording it came from stands still at the same second.
 */
export function Still({ farmId, path, alt = "", clip, at, box, state, label }: {
  farmId: FarmId; path: string | null; alt?: string;
  clip?: string | null; at?: number | null;
  box?: readonly number[] | null; state?: CameraState; label?: string;
}) {
  const { url, failed } = useMedia(farmId, path);
  const [ratio, setRatio] = useState(0);
  return (
    <span className="con-camera-still">
      {url ? <img src={url} alt={alt} onLoad={(e) => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} />
        : (failed || !path) && clip ? <Clip farmId={farmId} path={clip} playing={false} at={at ?? 0} onRatio={setRatio} />
        : <Blank busy={!failed && !!path}>{failed || !path ? L("장면 없음", "No frame") : L("받는 중", "Loading")}</Blank>}
      {ratio > 0 && <BoxOutline box={box} ratio={ratio} state={state} label={label} />}
    </span>
  );
}

/** A button whose answer is on the way: pressing it again does nothing, and the keyboard keeps its place on it. */
export function WaitButton({ waiting, onClick, ...rest }: Omit<ComponentProps<"button">, "type"> & { waiting: boolean }) {
  return <button {...rest} type="button" aria-disabled={waiting || undefined} onClick={waiting ? undefined : onClick} />;
}

/** Said on the picture itself, so a picture taken out of the screen is never mistaken for this farm's own. */
export function ExamplePlate({ still = false }: { still?: boolean }) {
  return <span className="con-camera-plate">{still ? L("예시 사진", "Example still") : L("예시 영상", "Example video")}</span>;
}

/** The line over two views: how the answers stand to each other, one plain fact about them, and what can be done. */
export function Verdict({ children, note, action }: { children: ReactNode; note?: string; action?: ReactNode }) {
  return <div className="con-camera-verdict"><strong role="status">{children}</strong>{note && <span>{note}</span>}{action}</div>;
}

/** One line per day and a tick at each sighting: the hour a finding comes back at reads down the days. */
export function SeenTimes({ days }: { days: SeenDay[] }) {
  if (!days.length) return null;
  const left = 46, width = 330, row = 20, w = width - left - 16;
  const X = (m: number) => left + (m / 1440) * w;
  const height = days.length * row + 20;
  return (
    <svg className="con-camera-seen" viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={L(`날짜별 보인 횟수: ${days.map((d) => `${d.day} ${d.minutes.length}번`).join(", ")}`, `Times seen per day: ${days.map((d) => `${d.day} ${d.minutes.length}`).join(", ")}`)}>
      {[0, 6, 12, 18, 24].map((h) => (
        <g key={h}>
          <line x1={X(h * 60)} x2={X(h * 60)} y1={0} y2={days.length * row} className="con-chart-grid" />
          <text x={X(h * 60)} y={height - 4} textAnchor="middle">{L(`${h}시`, `${h}`)}</text>
        </g>
      ))}
      {days.map((d, i) => (
        <g key={d.day} transform={`translate(0 ${i * row})`}>
          <text x={left - 10} y={row / 2 + 4.5} textAnchor="end">{d.day}</text>
          <line x1={left} x2={left + w} y1={row / 2} y2={row / 2} className="con-chart-grid" />
          {d.minutes.map((m, k) => <rect key={k} x={X(m) - 1.5} y={3} width={3} height={row - 6} className="con-camera-tick" />)}
        </g>
      ))}
    </svg>
  );
}
