import { lazy, startTransition, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { StartIntent } from "./FarmerWorkspace";
import { useFarmRuntime } from "./useFarmRuntime";
import { usePrefs } from "./Prefs";
import { L } from "./i18n";
import { useStill } from "./motion";
import { backOnce } from "./back-once";
import { VideoSessionProvider } from "../video-context";
import { systemName } from "./study-refs";
import { isConsoleHash } from "./console/route";
import { Guard } from "./console/Guard";
import { Coming, later } from "./later";
import "./farmer.css";
import "./console/theme.css";
import "./console/kit.css";
import "./console/shell.css";
import "./console/overview.css";
import "./console/plan.css";
/*
 * The introduction and the console are two files. A visitor gets the one the
 * address asks for, sent for before anything is drawn; the other follows when
 * the page has nothing else to do.
 */
const loadConsole = () => import("./FarmerWorkspace").then((m) => ({ default: m.FarmerWorkspace }));
const loadIntroduction = () => import("./Landing").then((m) => ({ default: m.Landing }));
const FarmerWorkspace = later(loadConsole);
const Landing = later(loadIntroduction);

/** "#dashboard" and the addresses under it, or having entered once in this tab, open the console. */
function opensInside(): boolean {
  if (typeof window === "undefined") return false;
  if (isConsoleHash(location.hash)) return true;
  try { return sessionStorage.getItem("farmer.entered") === "true"; } catch { return false; }
}
if (typeof window !== "undefined") void (opensInside() ? FarmerWorkspace : Landing).load().catch(() => undefined);

/** What index.html shows before the script runs, kept until the screen's own file is here. */
function Opening() {
  return <div className="boot" role="status"><i /><p>{L("불러오는 중입니다.", "Loading.")}</p></div>;
}

/** A fault of a whole screen, a file that did not arrive among them, said on a page of its own. */
class Whole extends Guard {
  render() {
    if (!this.state.error) return this.props.children;
    return <main className="farmer-workspace con con-alone" data-theme={document.documentElement.dataset.fmTheme}><div className="con-bar" aria-hidden="true" />{super.render()}</main>;
  }
}

/** Marks the step of the browser's history the old console stands on: its address is that of the settings it was opened from. */
const LEGACY = { legacy: true };
const onLegacyStep = () => typeof window !== "undefined" && (history.state as { legacy?: unknown } | null)?.legacy === true;
/** Back from the old console: the keyboard goes on from the row that opened it, else from the name of the screen that is up. */
function backFromLegacy() {
  let tries = 0;
  const id = window.setInterval(() => {
    const row = document.querySelector<HTMLElement>("[data-legacy]"), head = document.querySelector<HTMLElement>(".fm-world :is(h2, h3)");
    if (++tries < 40 && !row && (!head || location.hash.startsWith("#dashboard/settings"))) return;
    window.clearInterval(id);
    if (document.activeElement && document.activeElement !== document.body) return;
    const fold = row?.closest("details");
    if (fold) fold.open = true;
    if (!row && head && !head.matches("button, a, [tabindex]")) head.tabIndex = -1;
    (row ?? head)?.focus();
  }, 60);
}

// The old console styles the page itself, so its sheets are switched off while it is away.
let legacySheets: CSSStyleSheet[] = [];
const Legacy = lazy(async () => {
  const before = new Set(document.styleSheets);
  await Promise.all([
    import("../styles.css"),
    import("../operator-design.css"),
  ]);
  legacySheets = [...document.styleSheets].filter((sheet) => !before.has(sheet));
  return import("../App");
});
export default function FarmerRoot() {
  const runtime = useFarmRuntime("farm-wasabi-a");
  // Theme and language live at the root so a change redraws every screen at once.
  const { lang } = usePrefs();
  // On the page itself, for the old console and what is printed or drawn outside the screens.
  const { still } = useStill();
  useLayoutEffect(() => { document.documentElement.toggleAttribute("data-still", still); }, [still]);
  const [legacy, setLegacy] = useState(onLegacyStep);
  useLayoutEffect(() => { for (const sheet of legacySheets) sheet.disabled = !legacy; }, [legacy]);
  const [entry, setEntry] = useState<null | "map" | "research">(() => (opensInside() ? "map" : null));
  const [opened] = useState(entry);
  // The one not opened first is fetched while the page is idle, so going across is immediate.
  useEffect(() => {
    const other = () => void (entry === null ? FarmerWorkspace : Landing).load().catch(() => undefined);
    const saving = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (saving) return;
    const id = window.setTimeout(other, 4000);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The console names its own screens; the introduction carries the system's name.
  useEffect(() => { if (legacy) document.title = `${L("기존 운영 콘솔", "Legacy operations console")} | ${systemName()}`; else if (entry === null) document.title = systemName(); }, [entry, legacy, lang]);
  // Where to open inside the dashboard when a card or the plan on the first page is used.
  const [start, setStart] = useState<StartIntent | undefined>(undefined);
  const toTop = useRef(false);
  function enter(view: "map" | "research", intent?: StartIntent) {
    try { sessionStorage.setItem("farmer.entered", "true"); } catch { /* storage unavailable */ }
    // A step of its own, so the browser's back button returns to this page.
    if (!isConsoleHash(location.hash)) history.pushState(null, "", "#dashboard");
    toTop.current = true;
    // The screen that is up stays until the next one is ready to draw.
    startTransition(() => {
      setStart(intent);
      setEntry(view);
    });
  }
  function home() {
    try { sessionStorage.removeItem("farmer.entered"); } catch { /* storage unavailable */ }
    // A step of its own: the browser's back returns to the screen it was opened from.
    history.pushState(null, "", location.pathname);
    toTop.current = true;
    startTransition(() => {
      setStart(undefined);
      setEntry(null);
    });
  }
  function openLegacy() {
    history.pushState(LEGACY, "", location.hash);
    setStart(undefined);
    setLegacy(true);
  }
  /** The same way as the browser's back, so the step it was opened by is used up. */
  function leaveLegacy() { if (onLegacyStep()) backOnce(); else setLegacy(false); }
  const wasLegacy = useRef(legacy);
  useEffect(() => {
    if (wasLegacy.current && !legacy) { void runtime.refreshHistory(); backFromLegacy(); }
    wasLegacy.current = legacy;
  }, [legacy]); // eslint-disable-line react-hooks/exhaustive-deps
  // Going in, or home, opens at the top. The browser's own back returns to where the page was.
  useLayoutEffect(() => {
    if (!toTop.current) return;
    toTop.current = false;
    window.scrollTo(0, 0);
  }, [entry, start]);
  // Back past the console's first screen shows the first page again; forward returns to the console.
  useEffect(() => {
    const onPop = () => {
      setLegacy(onLegacyStep());
      const inside = isConsoleHash(location.hash);
      if (!inside) { try { sessionStorage.removeItem("farmer.entered"); } catch { /* storage unavailable */ } }
      setEntry((now) => (inside ? now ?? "map" : null));
      if (!inside) setStart(undefined);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return (
    <VideoSessionProvider>
      {legacy ? (
        <>
          <button
            className="fm-legacy-return"
            autoFocus
            onClick={leaveLegacy}
          >
            {L("우리 농장으로 돌아가기", "Back to my farm")}
          </button>
          <Suspense fallback={<p>{L("운영 화면을 불러오는 중…", "Loading the operations screen…")}</p>}>
            <Legacy runtime={runtime} onFarm={leaveLegacy} />
          </Suspense>
        </>
      ) : (
        <Whole name={L("화면", "The screen")} at={String(entry)} alone>
          <Coming fallback={<Opening />} hold={entry !== opened}>
            {entry === null ? (
              <Landing runtime={runtime} onEnter={(intent) => enter("map", intent)} onResearch={() => enter("research")} />
            ) : (
              <FarmerWorkspace key={`${entry}:${JSON.stringify(start ?? null)}`} runtime={runtime} initialView={entry} start={start} onLegacy={openLegacy} onHome={home} />
            )}
          </Coming>
        </Whole>
      )}
    </VideoSessionProvider>
  );
}
