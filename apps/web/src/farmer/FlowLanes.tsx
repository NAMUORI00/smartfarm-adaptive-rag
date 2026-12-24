import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { createPortal } from "react-dom";
import { FarmIcon } from "./FarmIcon";
import type { IconName } from "./FarmIcon";
import { AiMark } from "./AiBrief";
import { getLang, L } from "./i18n";
import type { Lang } from "./i18n";
import { laneName } from "./flow-model";
import type { Lane } from "./flow-model";
import { reducedMotion, useStopWhenStill } from "./motion";

/*
 * A process line, as a plant's own line is drawn: the work goes from the left
 * to the right in numbered steps along one line, and what a step takes from
 * elsewhere (the library, the site's readings) stands under it and is joined
 * from below. Every box is there and readable from the start; playing only
 * marks the step at work and shows the data moving on the line into it.
 *
 * Between 900 and 1279px the line is folded once; narrower, it runs down the
 * page. The style sheet does all of that, so nothing is measured.
 */

/** Where a box stands: its first column, how many it covers, its row, and how many rows it covers. */
export type Spot = readonly [col: number, span?: number, row?: number, rows?: number];

type Box = {
  id: string;
  lane: Lane;
  /** Said instead of the lane's name, where the lane is not this farm's. */
  where?: string;
  title: string;
  body?: ReactNode;
  /** What it shows is here before the run is (the question, the pictures): shown while the rest is awaited. */
  early?: boolean;
  /** On a wide screen, and folded once. */
  wide: Spot;
  mid: Spot;
};
export type FlowStep = Box & {
  /** What the study's own design does in this step. */
  role?: string;
  /** The kind of model at work, never its product name. */
  kind?: string;
  /** What goes on to the next step. */
  out?: string | null;
};
export type FlowFeed = Box & {
  /** The step that uses it, and what it hands over. */
  to: string;
  label?: string | null;
};
/** What is taken off the line at one step and joins it again further on, passing under the steps between. */
export type FlowBypass = { label: string; from: number; to: number; row: number };

/**
 * The line's height once its records are in, kept while they load so that nothing under it moves:
 * in each language wide, folded, down the page on a tablet and a small one, and on a phone. The rest
 * says how the boxes share what they do not fill yet (0: it stands as it is): by rows, wide and folded, and in reading order down the page.
 */
export type Hold = Record<Lang, readonly [number, number, number, number, number]> & {
  wide: readonly [number, number];
  mid: readonly [number, number, number, number];
  down: readonly number[];
};

const LANE_ICON: Record<Exclude<Lane, "ai">, IconName> = { screen: "screen", server: "server", field: "sensor" };
const STEP_MS = 1400;

export function LaneMark({ lane }: { lane: Lane }) {
  return lane === "ai" ? <AiMark /> : <FarmIcon name={LANE_ICON[lane]} />;
}

/** Where a step's work is done. The AI's mark is already the word, so only the rest of its name follows it. */
function Where({ lane, where }: { lane: Lane; where?: string }) {
  return <><LaneMark lane={lane} />{where ?? (lane === "ai" ? L("모델", "model") : laneName(lane))}</>;
}

/** The section a flow stands in: the place beside its tabs for the flow's own controls, and whether the flow's name is already read there. */
export const FlowSlot = createContext<{ tools: HTMLElement | null; named: boolean }>({ tools: null, named: false });

/**
 * Plays a flow once it comes into view, a step at a time, and stops at the
 * finished drawing. New data (a run made now) replays it. With reduced motion
 * nothing starts by itself: the finished drawing stands, and asking for it
 * walks through the steps with nothing moving on the line.
 */
function useFlowPlayer(count: number, resetKey: string, ready: boolean) {
  const last = count - 1;
  const [step, setStep] = useState(() => (reducedMotion() ? last : -1));
  const [playing, setPlaying] = useState(false);
  const seen = useRef(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (reducedMotion()) { setStep(last); return; }
    setStep(-1);
    setPlaying(ready && seen.current);
  }, [resetKey, last, ready]);
  useEffect(() => {
    const el = ref.current;
    if (!el || !ready) return;
    // A tall board (a phone runs every step down the page) counts as seen once its top is well inside the screen.
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting) && !seen.current && !reducedMotion()) { seen.current = true; setPlaying(true); }
    }, { threshold: 0, rootMargin: "0px 0px -35% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [ready]);
  useEffect(() => {
    if (!playing) return;
    if (step >= last) { setPlaying(false); return; }
    const id = window.setTimeout(() => setStep((s) => Math.min(last, s + 1)), step < 0 ? 300 : STEP_MS);
    return () => window.clearTimeout(id);
  }, [playing, step, last]);
  // The last step is shown working as long as the others before the drawing comes to rest.
  const [rested, setRested] = useState(reducedMotion);
  useEffect(() => {
    if (step < last) { setRested(false); return; }
    const id = window.setTimeout(() => setRested(true), STEP_MS);
    return () => window.clearTimeout(id);
  }, [step, last]);
  useStopWhenStill(() => { setPlaying(false); setStep(last); setRested(true); });
  const replay = useCallback(() => { setStep(-1); setPlaying(true); }, []);
  // On the last step there is nothing left to stop but the step itself.
  const toggle = useCallback(() => { if (step >= last) setRested(true); else setPlaying((p) => !p); }, [step, last]);
  return { ref, step, playing: playing || (step >= last && !rested), done: step >= last && rested, replay, toggle };
}

/**
 * One flow on its board. `state` says whether its records have come: until
 * they do the steps stand with empty places kept for them, and when there are
 * none the steps stay as names with one sentence over them.
 */
export function FlowBoard({ title, notice, old = false, tools, steps, feeds = [], bypass, columns, resetKey, state, waiting, hold }: {
  title: string;
  /** Something the reader must know about this run (it failed, it is a saved one). */
  notice?: ReactNode;
  /** Its figures are the last ones received, not today's: set back, with the notice saying when. */
  old?: boolean;
  tools?: ReactNode;
  steps: FlowStep[];
  feeds?: FlowFeed[];
  bypass?: FlowBypass | null;
  /** Relative widths of the columns, on a wide screen and folded. */
  columns: { wide: number[]; mid: number[] };
  resetKey: string;
  state: "ready" | "wait" | "none";
  waiting: string;
  hold: Hold;
}) {
  const { tools: slot, named } = useContext(FlowSlot);
  const player = useFlowPlayer(steps.length, resetKey, state === "ready");
  const { step, done } = player;
  // A farm with no such record: the place kept for it is given up while it is still below the screen, or once it is a screen above, so the page never closes up under a reader.
  const [looked, setLooked] = useState(true), held = state === "wait" || (state === "none" && looked);
  useEffect(() => {
    const el = player.ref.current;
    if (state !== "none" || !el) { setLooked(true); return; }
    const io = new IntersectionObserver((entries) => { if (!entries[entries.length - 1].isIntersecting) setLooked(false); }, { rootMargin: "100% 0px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [state, player.ref]);
  const label = player.playing ? L("멈춤", "Pause") : done ? L("다시 보기", "Play again") : L("재생", "Play");
  const at = (col: string, row: string, [c, n = 1, r = 1, h = 1]: Spot) => ({ [`--${col}`]: `${c} / span ${n}`, [`--${row}`]: `${r} / span ${h}` });
  const seats: Box[] = steps.flatMap((s) => [s, ...feeds.filter((f) => f.to === s.id)]);
  const spot = (b: Box) => ({ ...at("wc", "wr", b.wide), ...at("mc", "mr", b.mid), ...(held ? { "--share": hold.down[seats.indexOf(b)] ?? 1 } : {}) }) as CSSProperties;
  const tracks = (list: number[]) => list.map((c) => `minmax(0, ${c}fr)`).join(" ");
  const shares = (list: readonly number[]) => list.map((n) => (n ? `${n}fr` : "auto")).join(" ");
  const kept = !held ? undefined : {
    ...Object.fromEntries(hold[getLang()].map((h, i) => [`--hold-${i + 1}`, `${h}px`])),
    "--rows-wide": shares(hold.wide), "--rows-mid": `${shares(hold.mid.slice(0, 2))} 32px ${shares(hold.mid.slice(2))}`,
  } as CSSProperties;
  // Once its records are in, a box shows them; until then what is already here, or an empty place.
  const fill = (b: Box) => (b.body && (state === "ready" || (state === "wait" && b.early)) ? <div className="con-land-body">{b.body}</div> : state === "wait" ? <i className="con-land-wait" aria-hidden="true" /> : null);
  const head = (b: Box & { kind?: string }, part?: ReactNode) => (
    <div className="con-land-box-head">
      <h4>{part}{b.title}</h4>
      <p><Where lane={b.lane} where={b.where} />{b.kind && <em>{b.kind}</em>}</p>
    </div>
  );
  return (
    <div ref={player.ref} className={`con-land-board is-${state} ${held ? "is-held" : ""} ${old ? "is-old" : ""}`} style={kept} role="group" aria-label={title}>
      {!named && <h3 className="con-sr">{title}</h3>}
      {slot && createPortal(
        <>
          {tools}
          {state === "wait" && <span className="con-land-waiting" role="status"><FarmIcon name="clock" /><span>{waiting}</span></span>}
          {state === "ready" && (
            <button type="button" className="con-btn con-land-play" onClick={done ? player.replay : player.toggle}>
              <FarmIcon name={player.playing ? "pause" : done ? "refresh" : "play"} /><span>{label}</span>
            </button>
          )}
        </>, slot)}
      {notice}
      <ol
        className="con-land-line"
        style={{ "--wide": tracks(columns.wide), "--mid": tracks(columns.mid) } as CSSProperties}
      >
        {steps.map((s, i) => {
          const next = steps[i + 1], working = state === "ready" && !done && step === i, sends = state === "ready" && !done && step === i + 1;
          const own = feeds.filter((f) => f.to === s.id), before = i ? steps[i - 1].out : null;
          // Folded, the line leaves the row's last step to come back under it.
          const row = s.mid[2] ?? 1, turns = !!next && (next.mid[2] ?? 1) > row, turned = i > 0 && (steps[i - 1].mid[2] ?? 1) < row;
          return [
            <li key={s.id} className={`con-land-step ${working ? "is-now" : ""} ${sends ? "is-sending" : ""} ${turns ? "is-turning" : ""} ${turned ? "is-turned" : ""} ${next ? "" : "is-last"} ${(s.mid[1] ?? 1) > 1 ? "is-broad" : ""}`} style={spot(s)} aria-current={working ? "step" : undefined}>
              {before && <span className="con-land-pass">{before}</span>}
              <i className={`con-land-no ${s.role ? "is-ai" : ""}`}>{i + 1}</i>
              {next && <span className="con-land-way"><u aria-hidden="true" />{s.out && <b>{s.out}</b>}</span>}
              <div className="con-land-box">
                {head(s)}
                {s.role && <p className="con-land-role">{s.role}</p>}
                {fill(s)}
              </div>
              {own.map((f) => <span key={f.id} className={`con-land-rise ${working ? "is-sending" : ""}`}><u aria-hidden="true" />{f.label && <b>{f.label}</b>}</span>)}
            </li>,
            ...own.map((f) => (
              <li key={f.id} className={`con-land-feed of-${f.id}`} style={spot(f)}>
                <div className="con-land-box">
                  {head(f, <span className="con-sr">{L(`${i + 1}번 단계에 쓰는 자료, `, `For step ${i + 1}, `)}</span>)}
                  {state === "none" && f.body ? <div className="con-land-body">{f.body}</div> : fill(f)}
                </div>
              </li>
            )),
          ];
        })}
        {bypass && (
          <li className="con-land-bypass" style={{ gridColumn: `${bypass.from} / ${bypass.to}`, gridRow: bypass.row } as CSSProperties}>
            <i /><b>{bypass.label}</b><i />
          </li>
        )}
        <li className="con-land-turn" role="presentation" aria-hidden="true"><i /><i /></li>
      </ol>
    </div>
  );
}
