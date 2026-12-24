import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { FarmId } from "../types";
import { harvestGuide, metricReference, passageSource } from "./assist-api";
import type { HarvestGuide, MetricReference, Passage } from "./assist-api";
import { AiMark } from "./AiBrief";
import { plainMarks } from "./console/chat-answer";
import { foreign } from "./console/tongue";
import { readFailure, worthRetry } from "./console/work-form";
import type { ReaderTarget } from "./DocReader";
import { FarmIcon } from "./FarmIcon";
import { periodState, periodStateText, periodText, seoulToday } from "./harvest-periods";
import { L, term } from "./i18n";
import { RefNote } from "./RefNote";
import "./console/chat.css";

/** The quoted sentences, stepped through in the reader in the order shown. */
export const passageTarget = (passages: Passage[], start = 0): ReaderTarget => ({
  passages: passages.map((p) => ({ documentId: p.document_id ?? p.source_id, chunkId: p.chunk_id ?? null, text: p.sentence, kind: "quote" as const })),
  start,
});

/** A quoted sentence names its source; with the reader it opens there, else the source site. */
export function PassageSource({ passages, index, onOpen }: { passages: Passage[]; index: number; onOpen?: (target: ReaderTarget) => void }) {
  const p = passages[index];
  const said = plainMarks(passageSource(p));
  // The guide keeps its own title; only the page is said in the reader's language.
  const name = <span lang={foreign(said)}>{L(said, said.replace(/(\d+)\s*쪽/g, "p. $1"))}</span>;
  if (onOpen) return <button type="button" className="con-chat-guide-open" onClick={() => onOpen(passageTarget(passages, index))}><FarmIcon name="file" />{name}</button>;
  return (
    <small>
      {name}
      {p.source_url && /^https?:/.test(p.source_url) && <>, <a href={p.source_url} target="_blank" rel="noreferrer">{L("원문", "Source")}</a></>}
    </small>
  );
}

type Loaded<T> = { state: "idle" | "loading" | "ready" | "error"; data: T | null; failed?: unknown };

/** A line that opens what the growing guides say, read only when a person asks for it. */
function GuideBox<T>({ title, load, row = false, children }: {
  title: string;
  load: () => Promise<T>;
  /** One of the panel's own folding rows, rather than a line under a reading. */
  row?: boolean;
  children: (data: T) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [got, setGot] = useState<Loaded<T>>({ state: "idle", data: null });
  /** Keeps the keyboard's place while the pressed button is away. */
  const line = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open || got.state !== "idle") return;
    setGot({ state: "loading", data: null });
    load().then((data) => setGot({ state: "ready", data })).catch((e: unknown) => setGot({ state: "error", data: null, failed: e }));
  }, [open, got.state]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <details className={`con-chat-guide ${row ? "con-fold" : ""}`} onToggle={(e) => { setOpen(e.currentTarget.open); if (e.currentTarget.open && got.state === "error") setGot({ state: "idle", data: null }); }}>
      <summary ref={line}><AiMark />{title}{!row && <FarmIcon name="chevron" />}</summary>
      {open && (
        <div>
          {got.state === "loading" && <p role="status">{L("재배 자료를 찾는 중입니다.", "Searching the growing guides.")}</p>}
          {got.state === "error" && <p role="status">{readFailure(got.failed, L("자료를 불러오지 못했습니다.", "Could not load the guides."))}</p>}
          {got.state === "error" && worthRetry(got.failed) && <button type="button" className="con-btn" onClick={() => { line.current?.focus({ preventScroll: true }); setGot({ state: "idle", data: null }); }}>{L("다시 받기", "Try again")}</button>}
          {got.state === "ready" && got.data && children(got.data)}
        </div>
      )}
    </details>
  );
}

/**
 * "이 값 괜찮아?": the sentences the growing guides give for this reading,
 * quoted with their page. Shown next to the farm's own range, never merged
 * into it: a guide sentence is a reference, not this farm's setting.
 */
export function MetricReferenceBox({ farmId, metricKey, hasFarmRange, onOpen }: { farmId: FarmId; metricKey: string; hasFarmRange: boolean; onOpen?: (target: ReaderTarget) => void }) {
  return (
    <GuideBox<MetricReference> key={`${farmId}:${metricKey}`} title={hasFarmRange ? L("재배 자료 기준과 비교", "Compare with the growing guides") : L("재배 자료 기준 보기", "See the growing guides' range")} load={() => metricReference(farmId, metricKey)}>
      {(data) => data.passages.length ? (
        <>
          <ul>{data.passages.map((p, i) => <li key={`${p.source_id}:${p.sentence}`}><q lang="ko">{p.sentence}</q><PassageSource passages={data.passages} index={i} onOpen={onOpen} /></li>)}</ul>
          <small>{hasFarmRange ? L("자료의 문장은 참고이며 이 농장의 재배 기준을 바꾸지 않습니다.", "Guide sentences are for reference and do not change this farm's own range.") : L("이 값에는 농장 기준이 없습니다. 자료의 문장은 참고입니다.", "No farm range is registered for this value. Guide sentences are for reference.")}</small>
        </>
      ) : <p>{L("이 값의 기준을 적은 문장을 재배 자료에서 찾지 못했습니다.", "No sentence giving this value's range was found in the guides.")}</p>}
    </GuideBox>
  );
}

/**
 * The guides' harvest periods, each dated from this cycle's planting and
 * placed against today. A period is dated only when it speaks of the part this
 * cycle harvests (a leaf crop is not given the rhizome's growing period).
 */
export function HarvestGuideBox({ farmId, cycleId, onOpen }: { farmId: FarmId; cycleId: string; onOpen?: (target: ReaderTarget) => void }) {
  const today = seoulToday();
  return (
    <GuideBox<HarvestGuide> row key={`${farmId}:${cycleId}`} title={L("자료 기준 수확 시기", "Harvest time in the guides")} load={() => harvestGuide(farmId, cycleId)}>
      {(data) => {
        const part = data.harvest_part ?? "";
        const undated = data.passages.some((p) => (p.periods?.length ?? 0) > 0 && !p.for_harvest);
        return (
          <>
            {data.passages.length ? (
              <ul>
                {data.passages.map((p, i) => (
                  <li key={`${p.source_id}:${p.sentence}`}>
                    <q lang="ko">{p.sentence}</q>
                    {p.for_harvest && p.periods?.map((w, n) => {
                      const at = periodState(w, today);
                      return <span key={n} className="con-chat-guide-when">{periodText(w)}<em className={`con-tag ${at === "now" ? "is-ok" : ""}`}>{periodStateText(at)}</em></span>;
                    })}
                    <PassageSource passages={data.passages} index={i} onOpen={onOpen} />
                  </li>
                ))}
              </ul>
            ) : <p>{L("수확 시기를 적은 문장을 재배 자료에서 찾지 못했습니다.", "No sentence about harvest time was found in the guides.")}</p>}
            {undated && (
              <small>
                {part
                  ? L(`수확 부위(${part})와 맞지 않는 기간 문장은 수확 날짜로 바꾸지 않았습니다.`, `Period sentences that do not match this cycle's harvest part (${term(part)}) are not turned into harvest dates.`)
                  : L("이 회차의 수확 부위와 맞지 않는 기간 문장은 수확 날짜로 바꾸지 않았습니다.", "Period sentences that do not match this cycle's harvest part are not turned into harvest dates.")}
              </small>
            )}
            <RefNote kind="harvest" compact />
          </>
        );
      }}
    </GuideBox>
  );
}
