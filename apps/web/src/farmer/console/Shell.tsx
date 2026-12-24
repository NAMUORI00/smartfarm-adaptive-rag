import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { FarmIcon } from "../FarmIcon";
import type { IconName } from "../FarmIcon";
import { L } from "../i18n";
import { Prefs } from "../Prefs";
import { useFocusReturn, useKeysWithin, useSetAside } from "./finder-window";
import { findKeys } from "./shortcuts";
import { labelWidth } from "./plan-geometry";
import { quietText } from "./camera-quiet";
import type { QuietCamera } from "./camera-quiet";
import type { ConsoleView } from "./route";

/** The console's sections, in the order a day goes: what stands now, why, with what, for which crop, seen by whom, and what was written down. */
export type Section = { id: ConsoleView; label: string; icon: IconName; count?: number; warn?: boolean; countLabel?: string };

/**
 * How many wait there, and of what: the words are always read out with the
 * screen's name, and come out under the tab while it is pointed at or stands
 * under the keyboard.
 */
const Count = ({ s }: { s: Section }) => (s.count ? <><em className={`con-count ${s.warn ? "is-warn" : ""}`} aria-hidden="true">{s.count}</em><span className="con-count-said">{" "}{s.countLabel}</span></> : null);

export function sections({ devices, cameras, alerts, quiet = [] }: { devices: number; cameras: number; alerts: number; /** Cameras that show nothing: they wait there as well. */ quiet?: readonly QuietCamera[] }): Section[] {
  return [
    { id: "map", label: L("현황", "Overview"), icon: "map" },
    { id: "climate", label: L("환경", "Climate"), icon: "trend" },
    { id: "equipment", label: L("설비", "Equipment"), icon: "controls", count: devices, warn: true, countLabel: L(`확인 필요 ${devices}대`, `${devices} to check`) },
    { id: "crops", label: L("재배", "Crops"), icon: "crop" },
    { id: "camera", label: L("카메라", "Cameras"), icon: "camera", count: cameras + quiet.length, warn: true, countLabel: [cameras > 0 && L(`확인 전 기록 ${cameras}건`, `${cameras} open ${cameras === 1 ? "record" : "records"}`), quiet.length > 0 && quietText(quiet)].filter(Boolean).join(", ") },
    { id: "log", label: L("기록", "Log"), icon: "records", count: alerts, countLabel: L(`확인하지 않은 경보 ${alerts}건`, `${alerts} ${alerts === 1 ? "alert" : "alerts"} not seen`) },
    { id: "library", label: L("자료실", "Library"), icon: "book" },
    { id: "business", label: L("경영", "Business"), icon: "money" },
  ];
}

/** The farm's name on two lines of about the same length: "고추냉이 고설베드" and "A동" are read together, never cut. */
function twoLines(name: string): [string, string] {
  const words = name.split(/\s+/);
  let best: [string, string] = [name, ""], least = labelWidth(name, 13);
  for (let i = 1; i < words.length; i += 1) {
    const pair: [string, string] = [words.slice(0, i).join(" "), words.slice(i).join(" ")], width = Math.max(labelWidth(pair[0], 13), labelWidth(pair[1], 13));
    if (width < least) { best = pair; least = width; }
  }
  return best;
}
/** What the farm is called when there is no room for more: "A동", "House A". Null when its name has no such part. */
const shortName = (name: string) => name.match(/\S+동$/)?.[0] ?? name.match(/(?:House|Building|Greenhouse) \S+$/i)?.[0] ?? null;

/** How far the bar can give way. The farm's full name goes only when nothing else is left to shorten. */
const FIT_STEPS = 13;
/**
 * The bar lets go of its least needed words first, a step at a time, until
 * everything fits: whatever the language, the counts and the window's width.
 * The steps are written on the bar as data-fit="1 2 3" and drawn in shell.css.
 */
function useFit(ref: RefObject<HTMLElement | null>, words: string) {
  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar) return;
    // Every measurement lays the page out again, so the step is found by halves, and looked for only when a width differs from what was found last.
    const over = (step: number) => {
      bar.dataset.fit = Array.from({ length: step }, (_, i) => i + 1).join(" ");
      return bar.scrollWidth > bar.clientWidth;
    };
    const widths = () => [bar, ...bar.children].map((el) => `${el.clientWidth}/${el.scrollWidth}`).join();
    let found = "";
    const fit = () => {
      if (found && widths() === found) return;
      let low = 0, high = FIT_STEPS;
      while (low < high) { const mid = (low + high) >> 1; if (over(mid)) low = mid + 1; else high = mid; }
      over(low);
      // The last step lets the names of the screens scroll: the one on screen stays in sight.
      if (low === FIT_STEPS) bar.querySelector(".con-nav [aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
      found = widths();
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(bar);
    // Wider letters, a reader's own spacing or font, change the parts and not the bar. A frame later: measuring changes the parts itself.
    let frame = 0;
    const parts = new ResizeObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(fit); });
    for (const part of bar.children) parts.observe(part);
    void document.fonts?.ready.then(fit);
    return () => { watch.disconnect(); parts.disconnect(); cancelAnimationFrame(frame); };
  }, [ref, words]);
}

export type LiveState = { state: "ok" | "wait" | "down"; text: string; time: string | null; title: string };

export function TopBar({ farmName, items, view, onView, onHome, onSearch, alarm, live, onRefresh, chatOpen, onChat, onHelp, settingsOpen, onSettings }: {
  farmName: string;
  items: Section[];
  view: ConsoleView;
  onView: (view: ConsoleView) => void;
  onHome?: () => void;
  onSearch: () => void;
  /** Null until the first readings arrive; with nothing open the button stays, grey, and says 0. */
  alarm: { count: number; tone: "danger" | "attention" | "none"; open: boolean; title: string; onToggle: () => void } | null;
  live: LiveState;
  onRefresh: () => void;
  chatOpen: boolean;
  onChat: () => void;
  onHelp: () => void;
  settingsOpen: boolean;
  onSettings: () => void;
}) {
  const bar = useRef<HTMLElement>(null);
  useFit(bar, [farmName, ...items.map((s) => `${s.label}${s.count ?? ""}`), alarm?.count, live.text, live.time, L("ko", "en")].join("|"));
  const [upper, lower] = twoLines(farmName), short = shortName(farmName), ask = L("AI 상담", "Ask AI");
  return (
    <header className="con-bar" ref={bar}>
      {onHome && (
        <button type="button" className="con-home" aria-label={L("첫 화면으로", "Home page")} title={L("첫 화면으로", "Home page")} onClick={onHome}><FarmIcon name="home" /></button>
      )}
      <h1 className={`con-farm ${short ? "has-short" : ""}`} title={farmName}><span>{upper}{lower && " "}</span>{lower && <span>{lower}</span>}{short && <b aria-hidden="true">{short}</b>}</h1>
      <nav className="con-nav" aria-label={L("화면", "Screens")}>
        {items.map((s) => (
          <button key={s.id} type="button" data-view={s.id} aria-current={view === s.id ? "page" : undefined} onClick={() => onView(s.id)}>
            {s.label}<Count s={s} />
          </button>
        ))}
      </nav>
      <div className="con-tools">
        <button type="button" className="con-search" aria-haspopup="dialog" aria-label={`${L("찾기", "Search")} ${findKeys()}`} title={L(`베드, 설비, 측정값, 자료 찾기 (${findKeys()})`, `Find a bed, device, reading or guide (${findKeys()})`)} aria-keyshortcuts="Control+K Meta+K" onClick={onSearch}>
          <FarmIcon name="search" /><span>{L("찾기", "Search")}</span>{" "}<kbd aria-hidden="true">{findKeys()}</kbd>
        </button>
        {alarm && (
          <button type="button" className={`con-alarm is-${alarm.tone}`} aria-expanded={alarm.open} aria-haspopup="dialog" title={alarm.title} aria-label={`${L("경보", "Alerts")} ${alarm.count}, ${alarm.title}`} onClick={alarm.onToggle}>
            <FarmIcon name="warning" /><span>{L("경보", "Alerts")}</span> <b>{alarm.count}</b>
          </button>
        )}
        <button type="button" className={`con-live is-${live.state}`} title={live.title} aria-label={L(`${live.text}${live.time ? ` ${live.time} 기준` : ""}, 누르면 다시 받습니다`, `${live.text}${live.time ? ` ${live.time}` : ""}, press to refresh`)} onClick={onRefresh}>
          <span className={`con-lamp is-${live.state === "ok" ? "ok" : live.state === "wait" ? "off" : "warn"}`} aria-hidden="true" />
          <b>{live.text}</b>{live.time && <> <time>{live.time}</time></>}
        </button>
        <button type="button" className="con-chat-btn" aria-label={ask} title={ask} aria-expanded={chatOpen} aria-controls="farm-chat" onClick={onChat}>
          <FarmIcon name="advisor" /><span>{ask}</span>
        </button>
        <button type="button" className="is-icon con-help" aria-label={L("사용법", "How to use")} title={L("사용법", "How to use")} onClick={onHelp}><FarmIcon name="help" /></button>
        <button type="button" className="is-icon con-set" aria-label={L("설정", "Settings")} title={L("설정", "Settings")} aria-pressed={settingsOpen} onClick={onSettings}><FarmIcon name="settings" /></button>
        <Prefs compact />
      </div>
    </header>
  );
}

/** Everything the tab bar has no room for, over the foot of the screen. Closing it gives the keyboard back to where it was. */
function MoreSheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useSetAside(ref);
  useKeysWithin(ref, onClose, true);
  useFocusReturn();
  useEffect(() => { ref.current?.querySelector<HTMLElement>("[data-first]")?.focus(); }, []);
  return (
    <div className="con-sheet" ref={ref} role="dialog" aria-modal="true" aria-label={L("다른 화면", "More screens")} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
      <div>
        <header role="presentation"><h2>{L("다른 화면", "More screens")}</h2><button type="button" className="con-sheet-shut" aria-label={L("닫기", "Close")} title={L("닫기", "Close")} onClick={onClose}><FarmIcon name="close" /></button></header>
        {children}
      </div>
    </div>
  );
}

/** The phone's tab bar: four places and everything else one tap further. */
export function TabBar({ items, view, onView, chatOpen, onChat, onSettings, onHelp, onHome }: {
  items: Section[]; view: ConsoleView; onView: (view: ConsoleView) => void; chatOpen: boolean; onChat: () => void; onSettings: () => void; onHelp: () => void; onHome?: () => void;
}) {
  const [more, setMore] = useState(false);
  const main = items.filter((s) => s.id === "map" || s.id === "climate" || s.id === "equipment");
  const rest = items.filter((s) => !main.includes(s));
  const go = (fn: () => void) => () => { setMore(false); fn(); };
  const inRest = !chatOpen && !main.some((s) => s.id === view);
  return (
    <>
      <nav className="con-tabbar" aria-label={L("화면", "Screens")}>
        {main.map((s) => (
          <button key={s.id} type="button" data-view={s.id} aria-current={view === s.id && !chatOpen ? "page" : undefined} onClick={go(() => onView(s.id))}>
            <FarmIcon name={s.icon} />{s.label}<Count s={s} />
          </button>
        ))}
        <button type="button" className="con-chat-tab" aria-expanded={chatOpen} aria-controls="farm-chat" onClick={go(onChat)}><FarmIcon name="advisor" />{L("AI 상담", "Ask AI")}</button>
        <button type="button" aria-haspopup="dialog" aria-expanded={more} aria-current={inRest ? "page" : undefined} onClick={() => setMore((v) => !v)}><FarmIcon name="menu" />{L("더보기", "More")}</button>
      </nav>
      {more && (
        <MoreSheet onClose={() => setMore(false)}>
          {rest.map((s, i) => (
            <button key={s.id} type="button" data-first={i === 0 || undefined} aria-current={view === s.id ? "page" : undefined} onClick={go(() => onView(s.id))}>
              <FarmIcon name={s.icon} />{s.label}<Count s={s} />
            </button>
          ))}
          <button type="button" aria-current={["settings", "research"].includes(view) ? "page" : undefined} onClick={go(onSettings)}><FarmIcon name="settings" />{L("설정", "Settings")}</button>
          <button type="button" onClick={go(onHelp)}><FarmIcon name="help" />{L("사용법", "How to use")}</button>
          {onHome && <button type="button" onClick={go(onHome)}><FarmIcon name="home" />{L("첫 화면으로", "Home page")}</button>}
          <Prefs />
        </MoreSheet>
      )}
    </>
  );
}
