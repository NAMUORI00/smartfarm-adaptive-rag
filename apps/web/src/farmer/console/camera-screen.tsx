import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { FarmId } from "../../types";
import { FarmIcon } from "../FarmIcon";
import { useMedia } from "../FeedMedia";
import { reducedMotion, useStopWhenStill } from "../motion";
import { L } from "../i18n";
import { stamp } from "../time-format";
import type { CameraState } from "./camera-model";
import { Blank, ExamplePlate, StateMark, Still } from "./camera-parts";

export type Recording = { id: string; path: string; recordedAt: string; seconds: number };
/** A single frame standing on the screen in place of the moving picture. */
export type Scene = { key: string; path: string | null; at: number | null; box: readonly number[] | null; state: CameraState; label: string; /** When the frame was recorded; null for an example still. */ recordedAt: string | null };

const clockText = (t: number) => L(`${t.toFixed(1)}초`, `${t.toFixed(1)} s`);

/**
 * The large picture. It opens on the frame a reading rests on when there is
 * one, since that is what someone came to see; playing runs the recording from
 * that second on. The bar below carries the recording's length with a tick at
 * the second of each such frame. Mount it with the recording's id as its key.
 */
export function CameraScreen({ farmId, name, recording, scene, marks, example, off, onPlay }: {
  farmId: FarmId;
  name: string;
  recording: Recording | null;
  scene: Scene | null;
  marks: number[];
  /** Generated example material: a video, or a still where no camera is set up. */
  example: "video" | "still" | null;
  /** The camera sends nothing, or the list stopped arriving: what stands here is old. */
  off: string | null;
  /** Playing leaves the single frame. */
  onPlay: () => void;
}) {
  const { url, failed } = useMedia(farmId, recording?.path ?? null);
  const figure = useRef<HTMLElement>(null), video = useRef<HTMLVideoElement>(null), slider = useRef<HTMLInputElement>(null), clock = useRef<HTMLSpanElement>(null);
  const [playing, setPlaying] = useState(() => !scene && !off && !reducedMotion());
  useStopWhenStill(() => setPlaying(false));
  const [full, setFull] = useState(false);
  const seconds = recording ? Math.max(1, recording.seconds) : 0;

  const paint = useRef((_: number) => undefined as void);
  paint.current = (t: number) => {
    if (slider.current) {
      slider.current.value = String(t);
      slider.current.style.setProperty("--at", `${Math.min(100, (t / seconds) * 100)}%`);
      slider.current.setAttribute("aria-valuetext", clockText(t));
    }
    if (clock.current) clock.current.textContent = clockText(t);
  };
  useEffect(() => {
    const el = video.current;
    if (!el || !url) return;
    if (!playing) { el.pause(); return; }
    void el.play().catch(() => setPlaying(false));
    let id = requestAnimationFrame(function draw() { paint.current(el.currentTime); id = requestAnimationFrame(draw); });
    return () => cancelAnimationFrame(id);
  }, [playing, url]);
  // A single frame stops the recording at its own second, so playing goes on from there.
  const at = scene?.at ?? null;
  useEffect(() => {
    if (!scene) return;
    setPlaying(false);
    if (video.current && at !== null) video.current.currentTime = at;
    paint.current(at ?? 0);
  }, [scene?.key, at, url]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const changed = () => setFull(document.fullscreenElement === figure.current);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);

  function toggle() {
    if (!recording || !url) return;
    if (scene) onPlay();
    setPlaying((v) => (scene ? true : !v));
  }
  function seek(t: number) {
    if (scene) onPlay();
    setPlaying(false);
    if (video.current) video.current.currentTime = t;
    paint.current(t);
  }
  const time = scene ? scene.recordedAt : recording?.recordedAt ?? null;
  return (
    <figure className="con-camera-screen" ref={figure} aria-label={L(`${name} 화면`, `${name} picture`)}>
      <div className={`con-camera-pic ${off ? "is-off" : ""}`} onClick={toggle}>
        {url ? <video ref={video} src={url} muted loop playsInline preload="auto" aria-hidden="true" tabIndex={-1} />
          : !scene && <Blank busy={!failed && !!recording}>{failed ? L("영상을 받지 못함", "Video not loaded") : recording ? L("영상 받는 중", "Loading video") : L("받은 영상 없음", "No video yet")}</Blank>}
        {scene && <Still key={scene.key} farmId={farmId} path={scene.path} clip={recording?.path} at={scene.at} box={scene.box} state={scene.state} label={scene.label} alt={scene.label ? L(`${name}, ${scene.label} 근거 장면`, `${name}, evidence frame for ${scene.label}`) : name} />}
        <span className="con-camera-plates">
          {example && <ExamplePlate still={example === "still"} />}
          {time && <span className="con-camera-plate"><time dateTime={time}>{stamp(time)}</time> {L("녹화", "recorded")}</span>}
          {off && <span className="con-camera-plate is-off"><StateMark state="none" />{off}</span>}
        </span>
      </div>
      <figcaption className="con-camera-bar">
        {recording && (
          <>
            <button type="button" className="con-camera-play" disabled={!url} aria-label={playing ? L("영상 멈춤", "Pause") : L("영상 재생", "Play")} title={playing ? L("영상 멈춤", "Pause") : L("영상 재생", "Play")} onClick={toggle}><FarmIcon name={playing ? "pause" : "play"} /></button>
            <span className="con-camera-track">
              {marks.map((m) => <i key={m} style={{ "--mark": m / seconds } as CSSProperties} aria-hidden="true" />)}
              <input ref={slider} type="range" min={0} max={seconds} step={0.1} defaultValue={at ?? 0} disabled={!url} aria-label={L("녹화 안의 위치", "Position in the recording")} onChange={(e) => seek(Number(e.currentTarget.value))} />
            </span>
            <span className="con-camera-clock"><span ref={clock}>{clockText(at ?? 0)}</span> / {L(`${Math.round(seconds)}초`, `${Math.round(seconds)} s`)}</span>
          </>
        )}
        {document.fullscreenEnabled && (
          <button type="button" className="con-camera-full" aria-label={full ? L("전체 화면 닫기", "Leave full screen") : L("전체 화면", "Full screen")} title={full ? L("전체 화면 닫기", "Leave full screen") : L("전체 화면", "Full screen")} onClick={() => void (full ? document.exitFullscreen() : figure.current?.requestFullscreen())}><FarmIcon name={full ? "close" : "expand"} /></button>
        )}
      </figcaption>
    </figure>
  );
}
