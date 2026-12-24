import { useEffect, useState } from "react";
import type { FarmId } from "../types";
import { farmRequest } from "../farm-spatial";
import { FarmIcon } from "./FarmIcon";
import { useMedia } from "./FeedMedia";
import { L } from "./i18n";

type ExampleClip = { id: string; title: string; source_label: string; source_url: string; license: string; attribution: string; difference: string };

/** What the server says about each shipped clip, for English screens. */
const ENGLISH: Record<string, { title: string; difference: string }> = {
  "water-stress-example": { title: "What a waterlogged field looks like", difference: "Flooding in an open cotton field in the United States. It is not a wasabi house or this farm, and its growing ranges do not apply here." },
};
const credit = (c: ExampleClip) => [c.attribution, c.license].join(", ").replaceAll(" · ", ", ").replace("원본 변경 없음", L("원본 변경 없음", "unchanged"));

/** Published clips to learn a symptom from. Not this farm, not a current bed, and named so on every line. */
export function ExampleVideos({ farmId }: { farmId: FarmId }) {
  const [clips, setClips] = useState<ExampleClip[]>([]);
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void farmRequest<{ clips: ExampleClip[] }>(farmId, "/v1/video/examples").then((v) => { if (live) setClips(v.clips); }).catch(() => undefined);
    return () => { live = false; };
  }, [farmId]);
  if (!clips.length) return null;
  return (
    <section className="con-camera-lessons" aria-labelledby="con-camera-lessons">
      <h3 id="con-camera-lessons" className="con-sub">{L("학습용 예시 영상", "Example videos for learning")}<small>{L("이 농장 영상이 아니며 판단 근거로 쓰지 않습니다", "Not this farm's footage and not used as evidence")}</small></h3>
      <ul>
        {clips.map((c) => (
          <li key={c.id}>
            <div>
              <strong>{L(c.title, ENGLISH[c.id]?.title ?? c.title)}</strong>
              <p>{L(c.difference, ENGLISH[c.id]?.difference ?? c.difference)}</p>
              <p className="con-camera-note">{credit(c)}</p>
            </div>
            <span className="con-camera-more">
              <a className="con-btn" href={c.source_url} target="_blank" rel="noreferrer"><FarmIcon name="external" />{L("출처와 이용 조건", "Source and terms")}</a>
              <button type="button" className="con-btn" aria-expanded={playing === c.id} onClick={() => setPlaying(playing === c.id ? null : c.id)}><FarmIcon name={playing === c.id ? "close" : "play"} />{playing === c.id ? L("영상 닫기", "Close video") : L("영상 보기", "Watch")}</button>
            </span>
            {playing === c.id && <LessonClip farmId={farmId} clip={c} />}
          </li>
        ))}
      </ul>
    </section>
  );
}
function LessonClip({ farmId, clip }: { farmId: FarmId; clip: ExampleClip }) {
  const { url, failed } = useMedia(farmId, `/v1/video/media/${clip.id}`);
  return (
    <div className="con-camera-lesson">
      {url ? <video src={url} controls preload="metadata" aria-label={clip.title} />
        : <p role="status">{failed ? L("이 영상은 지금 재생할 수 없습니다. 출처에서 볼 수 있습니다.", "This video cannot be played right now. It can be seen at its source.") : L("영상 받는 중", "Loading video")}</p>}
    </div>
  );
}
