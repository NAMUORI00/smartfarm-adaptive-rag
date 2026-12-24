import { useId, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { FarmIcon } from "./FarmIcon";
import { FlowSlot } from "./FlowLanes";
import { L } from "./i18n";
import { studyDesign } from "./study-refs";
import type { StudyNo } from "./study-refs";

/** One page of a study: a short name for its tab and the flow it draws. */
export type ResearchPage = { key: string; label: string; render: () => ReactNode };

/**
 * One of the three studies on the page: its name and the part it plays in the
 * farm system, the detailed design it carries, and its flows. Several flows
 * turn as the dashboard's own tabs do, by a click or the arrow keys; only the
 * open one is drawn.
 */
export function ResearchSection({ id, no, title, role, pages, onDemo }: {
  id: string;
  no: StudyNo;
  title: string;
  role: string;
  pages: ResearchPage[];
  /** Opens the dashboard where this study is at work. */
  onDemo: () => void;
}) {
  const [page, setPage] = useState(0);
  const [tools, setTools] = useState<HTMLElement | null>(null);
  const base = useId(), bar = useRef<HTMLDivElement>(null), strip = useRef<HTMLDivElement>(null);
  const count = pages.length, current = pages[Math.min(page, count - 1)];
  const go = (next: number) => { setPage(((next % count) + count) % count); };
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    const to = { ArrowRight: page + 1, ArrowLeft: page - 1, Home: 0, End: count - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const next = ((to % count) + count) % count;
    setPage(next);
    const tab = strip.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[next];
    tab?.focus();
    tab?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  // At the foot of a phone's long flow: the next one opens from its top.
  const turn = (step: number) => { go(page + step); bar.current?.scrollIntoView({ block: "start" }); strip.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[((page + step) % count + count) % count]?.focus({ preventScroll: true }); };
  return (
    <section id={id} className="con-land-sec" aria-labelledby={`${id}-title`}>
      <div className="con-land-in">
        <header className="con-land-sec-head">
          <h2 id={`${id}-title`} tabIndex={-1}><i className="con-land-no is-ai">{no}</i>{title}</h2>
          <p>{role}</p>
          <p className="con-land-design"><i className="con-land-key" aria-hidden="true" />{L(`세부 설계 [${no}]`, `Design [${no}]`)} <b>{studyDesign(no)}</b></p>
          <button type="button" className="con-btn" onClick={onDemo}><span>{L("대시보드에서 보기", "Open")}<i>{L("", " in dashboard")}</i></span><FarmIcon name="chevron" /></button>
        </header>
        <div className="con-land-sec-bar" ref={bar}>
          {count > 1 ? (
            <div className="con-land-tabs" role="tablist" aria-label={title} ref={strip} onKeyDown={key}>
              {pages.map((p, i) => (
                <button key={p.key} type="button" role="tab" id={`${base}-${p.key}`} aria-selected={i === page} aria-controls={`${base}-panel`} tabIndex={i === page ? 0 : -1} onClick={() => go(i)}>{p.label}</button>
              ))}
            </div>
          ) : <h3>{current.label}</h3>}
          <div className="con-land-sec-tools" ref={setTools} />
        </div>
      </div>
      <div className="con-land-ground">
        <div className="con-land-in" {...(count > 1 ? { role: "tabpanel", id: `${base}-panel`, "aria-labelledby": `${base}-${current.key}` } : {})}>
          <FlowSlot.Provider value={{ tools, named: count === 1 }} key={current.key}>{current.render()}</FlowSlot.Provider>
          {count > 1 && (
            <div className="con-land-turns">
              <button type="button" className="con-btn is-back" disabled={page === 0} onClick={() => turn(-1)}><FarmIcon name="chevron" />{L("이전", "Previous")}</button>
              <button type="button" className="con-btn" disabled={page === count - 1} onClick={() => turn(1)}>{L("다음", "Next")}<FarmIcon name="chevron" /></button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
