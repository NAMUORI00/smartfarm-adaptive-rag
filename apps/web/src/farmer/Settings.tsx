import { useEffect, useId, useState } from "react";
import type { ReactNode } from "react";
import type { FarmId } from "../types";
import { WaitButton } from "./console/camera-parts";
import { bring } from "./console/library-dom";
import { FarmIcon } from "./FarmIcon";
import { L } from "./i18n";
import { setStill, useStill } from "./motion";
import type { NotifySupport } from "./notify";
import { OperatingPanel } from "./OperatingPanel";
import { RefNote } from "./RefNote";
import { ReplayNote } from "./ReplayNote";
import { kept } from "./storage";
import "./console/settings.css";

type Theme = "light" | "dark" | "system";

/** On or off as a cabinet switch: the word and the knob's side say the same thing. One that cannot be turned now stays under the keyboard, so what is said about it is still read. */
export function Switch({ on, onChange, label, disabled = false, autoFocus }: { on: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean; autoFocus?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} aria-disabled={disabled || undefined} autoFocus={autoFocus} className="con-settings-switch" onClick={() => { if (!disabled) onChange(!on); }}>
      <span className="con-settings-word" aria-hidden="true">{on ? L("켬", "On") : L("끔", "Off")}</span>
      <span className="con-settings-track" aria-hidden="true"><span /></span>
    </button>
  );
}

/** The groups in the order they are read: this device first, then the farm, then help. */
const GROUPS = () => ({
  screen: L("화면", "Screen"),
  alerts: L("알림", "Notifications"),
  farm: L("농장", "Farm"),
  ai: L("AI와 자료", "AI and guides"),
  links: L("연결", "Connection"),
  log: L("기록", "Records"),
  help: L("도움말", "Help"),
});
type GroupId = keyof ReturnType<typeof GROUPS>;
const headId = (id: GroupId) => `con-settings-${id}`;

function Group({ id, children }: { id: GroupId; children: ReactNode }) {
  return (
    <section className="con-settings-group" aria-labelledby={headId(id)}>
      <h3 id={headId(id)} tabIndex={-1}>{GROUPS()[id]}</h3>
      {children}
    </section>
  );
}

/** One setting: its name and what it does on the left, its control on the right, anything longer underneath. */
function Row({ name, note, control, children, className = "" }: { name: string; note?: ReactNode; control: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={`con-settings-row ${className}`}>
      <div className="con-settings-name"><strong>{name}</strong>{note && <p>{note}</p>}</div>
      <div className="con-settings-control">{control}</div>
      {children && <div className="con-settings-more">{children}</div>}
    </div>
  );
}

/** A row that opens another screen. */
function OpenRow({ name, note, verb, onClick }: { name: string; note: string; verb: string; onClick: () => void }) {
  return <Row name={name} note={note} control={<button type="button" className="con-btn" aria-label={`${name} ${verb}`} onClick={onClick}>{verb}<FarmIcon name="chevron" /></button>} />;
}

/** One of a few, the chosen one filled. While the choice is not made here it stays under the keyboard, so why is still read. */
function Choice<T extends string>({ label, value, options, onChange, fixed }: { label: string; value: T; options: { key: T; name: string; lang?: string }[]; onChange: (key: T) => void; /** The id of the words that say why it cannot be changed now. */ fixed?: string }) {
  return (
    <div className="con-seg" role="group" aria-label={label} aria-describedby={fixed}>
      {options.map((o) => <button type="button" key={o.key} lang={o.lang} aria-pressed={value === o.key} aria-disabled={fixed && value !== o.key ? true : undefined} onClick={() => { if (!fixed) onChange(o.key); }}>{o.name}</button>)}
    </div>
  );
}

/**
 * A connection, and asking it once more: the button says so until the answer
 * is in. What came stands in the row's own words; what did not is said under
 * the row at once, since those words may wait for a second miss.
 */
function LinkRow({ verb, name, note, ask, more, wide = false }: { verb: string; name: string; note: ReactNode; /** Resolves to what did not arrive, in words; empty when all of it did. */ ask: () => Promise<string>; more?: ReactNode; wide?: boolean }) {
  const [asking, setAsking] = useState(false), [missed, setMissed] = useState("");
  // By then the row itself says how the connection stands.
  useEffect(() => {
    if (!missed) return;
    const wait = window.setTimeout(() => setMissed(""), 12_000);
    return () => window.clearTimeout(wait);
  }, [missed]);
  const press = async () => { setMissed(""); setAsking(true); setMissed(await ask()); setAsking(false); };
  return (
    <Row
      className={wide ? "is-wide" : ""}
      name={name}
      note={note}
      control={<><WaitButton className="con-btn" aria-label={`${name} ${asking ? L("받는 중", "Loading") : verb}`} waiting={asking} onClick={() => void press()}>{asking ? L("받는 중", "Loading") : verb}</WaitButton>{more}</>}
    >
      <p role="status" className="con-settings-missed">{missed}</p>
    </Row>
  );
}

/**
 * Settings as a sheet: what a setting is on the left, its control on the right,
 * in seven groups and the review tools folded at the end. Where there is room
 * the sheet has two columns, what this device keeps and what the farm shares,
 * and all of it is seen at once; in one column the groups' names stay on top
 * and lead to them. On and off are said in words, and stopping the farm's
 * operation asks once more.
 */
export function Settings(props: {
  farmId: FarmId;
  notice: ReactNode;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  lang: string;
  setLang: (lang: "ko" | "en") => void;
  contrast: boolean;
  setContrast: (on: boolean) => void;
  privateRemote: boolean;
  /** Given while the farm's consent could not be read, and asks for it again: a switch would then say "off" without knowing. */
  askPrivateRemote?: () => void;
  onPrivateRemote: (on: boolean) => void;
  notify: boolean;
  notifyState: NotifySupport;
  onNotify: (on: boolean) => void;
  locationSummary: string;
  locationForm: ReactNode;
  onLibrary: () => void;
  onReport: () => void;
  onLog: () => void;
  onCamera: () => void;
  /** How the farm's server and cameras are heard, in words, and asking each again. */
  links: { server: string; source: string; cameras: string; cameraRecords: string; onServer: () => Promise<string>; onCameras: () => Promise<string> };
  onTour: () => void;
  onHome?: () => void;
  devTools: ReactNode;
}) {
  const [placing, setPlacing] = useState(false);
  const [askedConsent, setAskedConsent] = useState(false);
  const placeForm = useId(), stillWhy = useId();
  const { still, system } = useStill();
  // The frame reads this note at each press (FarmerWorkspace.tsx, keysOn).
  const [keys, setKeys] = useState(() => kept.get("farmer.shortcuts") !== "off");
  const onKeys = (on: boolean) => { setKeys(on); kept.set("farmer.shortcuts", on ? "on" : "off"); };
  const goTo = (id: GroupId) => {
    const head = document.getElementById(headId(id));
    bring(head);
    head?.focus({ preventScroll: true });
  };
  const notifying = props.notify && props.notifyState === "granted";
  return (
    <section className="con-view con-settings" aria-labelledby="con-settings-title">
      <header className="con-head">
        <h2 id="con-settings-title">{L("설정", "Settings")}</h2>
        <span className="con-head-note">{L("화면과 알림 설정은 이 기기에만 저장됩니다.", "Screen and notification settings are kept on this device only.")}</span>
        <nav className="con-settings-jump" aria-label={L("설정 묶음", "Settings groups")}>
          {(Object.entries(GROUPS()) as [GroupId, string][]).map(([id, name]) => <button type="button" key={id} onClick={() => goTo(id)}>{name}</button>)}
        </nav>
      </header>
      <div className="con-settings-desk">
        {props.notice}
        <div className="con-body">
          <ReplayNote className="con-settings-replay" />
          <div className="con-settings-sheet">
            <div>
              <Group id="screen">
                <Row
                  name={L("밝기", "Brightness")}
                  control={(
                    <Choice<Theme>
                      label={L("밝기", "Brightness")}
                      value={props.theme}
                      onChange={props.setTheme}
                      options={[
                        { key: "light", name: L("밝게", "Light") },
                        { key: "dark", name: L("어둡게", "Dark") },
                        { key: "system", name: L("기기 설정", "System") },
                      ]}
                    />
                  )}
                />
                <Row
                  name={L("언어", "Language")}
                  control={<Choice<"ko" | "en"> label={L("언어", "Language")} value={props.lang === "en" ? "en" : "ko"} onChange={props.setLang} options={[{ key: "ko", name: "한국어", lang: "ko" }, { key: "en", name: "English", lang: "en" }]} />}
                />
                <Row
                  name={L("선명하게 보기", "High contrast")}
                  note={L("글자와 선을 더 진하게 보입니다.", "Text and lines stand out more.")}
                  control={<Switch on={props.contrast} onChange={props.setContrast} label={L("선명하게 보기", "High contrast")} />}
                />
                <Row
                  name={L("움직임", "Motion")}
                  note={system
                    ? <span id={stillWhy}>{L("이 기기의 설정이 움직임을 줄이게 되어 있어 줄여서 보입니다. 바꾸려면 기기 설정에서 바꾸세요.", "This device is set to reduce motion, so it is reduced here. Change it in the device's own settings.")}</span>
                    : L("줄이면 도는 팬과 흐르는 물, 화면이 미끄러지는 움직임을 멈춥니다.", "Reduced stops turning fans, flowing water and sliding screens.")}
                  control={<Choice<"on" | "less"> label={L("움직임", "Motion")} value={still ? "less" : "on"} fixed={system ? stillWhy : undefined} onChange={(key) => setStill(key === "less")} options={[{ key: "on", name: L("보임", "Shown") }, { key: "less", name: L("줄임", "Reduced") }]} />}
                />
                <Row
                  className="is-keys"
                  name={L("한 글자 단축키", "Single-key shortcuts")}
                  note={keys
                    ? L("글자나 숫자 키 하나로 화면을 옮깁니다. 목록은 ? 키로 엽니다.", "One letter or number key moves between screens. Press ? for the list.")
                    : L("글자나 숫자 키를 눌러도 화면이 바뀌지 않습니다.", "Pressing a letter or number key does nothing.")}
                  control={<Switch on={keys} onChange={onKeys} label={L("한 글자 단축키", "Single-key shortcuts")} />}
                />
              </Group>
              <Group id="alerts">
                <Row
                  name={L("브라우저 알림", "Browser notifications")}
                  note={<>
                    {L("화면을 내려 둔 동안 긴급 경보가 새로 열리거나 '먼저 볼 곳' 1순위가 바뀌면 알립니다.", "While this tab is in the background, a new urgent alert or a new top item is shown as a notification.")}
                    {props.notifyState === "default" && L(" 켤 때 브라우저가 묻는 창에서 허용해야 합니다.", " It needs your permission, which the browser asks for when this is turned on.")}
                  </>}
                  control={<Switch on={notifying} onChange={props.onNotify} label={L("브라우저 알림", "Browser notifications")} disabled={props.notifyState === "unsupported"} />}
                >
                  {props.notifyState === "unsupported" ? <p role="status">{L("이 브라우저에서는 알림을 띄울 수 없습니다.", "This browser cannot show notifications for this page.")}</p>
                    : props.notifyState === "denied" ? <p role="status">{L("브라우저가 이 사이트의 알림을 막고 있습니다. 주소창의 사이트 설정에서 알림을 허용한 뒤 다시 켜세요.", "The browser is blocking notifications for this site. Allow them in the site settings, then turn this on again.")}</p>
                      : notifying ? <RefNote kind="notify" compact /> : null}
                </Row>
              </Group>
            </div>
            <div>
              <Group id="farm">
                <Row
                  className="is-wide"
                  name={L("농장 운영", "Farm operation")}
                  note={L("멈추면 새 기록과 측정값이 들어오지 않습니다.", "While it is stopped, no new records or readings come in.")}
                  control={<OperatingPanel farmId={props.farmId} />}
                />
                <Row
                  name={L("날씨 위치", "Weather location")}
                  note={props.locationSummary}
                  control={<button type="button" className="con-btn" aria-expanded={placing} aria-controls={placing ? placeForm : undefined} onClick={() => setPlacing((v) => !v)}>{placing ? L("접기", "Close") : L("위치 바꾸기", "Change the location")}<FarmIcon name={placing ? "up" : "down"} /></button>}
                >
                  {placing && <div id={placeForm} className="con-settings-place">{props.locationForm}</div>}
                </Row>
              </Group>
              <Group id="ai">
                <Row
                  name={L("농장 전용 자료도 AI로 요약", "Let the AI read farm-only records")}
                  note={L("켜면 우리 농장 절차와 기록이 섞인 질문도 외부 AI가 읽고 답합니다. 끄면 원문 발췌로만 답합니다.", "When on, questions involving the farm's own procedures and records are also read by the outside AI. When off, those answers only quote the sources.")}
                  control={props.askPrivateRemote
                    ? <button type="button" className="con-btn" onClick={() => { setAskedConsent(true); props.askPrivateRemote?.(); }}>{L("다시 받기", "Try again")}</button>
                    // The button above leaves with its answer: the keyboard goes on from the switch in its place.
                    : <Switch autoFocus={askedConsent} on={props.privateRemote} onChange={props.onPrivateRemote} label={L("농장 전용 자료도 AI로 요약", "Let the AI read farm-only records")} />}
                >
                  {props.askPrivateRemote && <p role="status">{L("지금 켜져 있는지 받지 못했습니다.", "Whether this is on could not be fetched.")}</p>}
                </Row>
                <OpenRow name={L("자료실", "Library")} note={L("AI 상담이 찾아서 인용하는 재배 자료", "The growing guides the AI advisor searches and cites")} verb={L("열기", "Open")} onClick={props.onLibrary} />
              </Group>
              <Group id="links">
                <LinkRow name={L("농장 서버", "Farm server")} note={props.links.server} verb={L("다시 받기", "Refresh")} ask={props.links.onServer} />
                <Row name={L("값의 출처", "Source of the values")} note={props.links.source} control={null} />
                <LinkRow
                  wide
                  name={L("카메라", "Cameras")}
                  note={<>{props.links.cameras}{" "}{props.links.cameraRecords}</>}
                  verb={L("연결 다시 확인", "Check again")}
                  ask={props.links.onCameras}
                  more={<button type="button" className="con-btn" aria-label={L("카메라 열기", "Open the cameras")} onClick={props.onCamera}>{L("열기", "Open")}<FarmIcon name="chevron" /></button>}
                />
              </Group>
              <Group id="log">
                <OpenRow name={L("주간 보고서", "Weekly report")} note={L("지난 7일의 수확, 경보, 허용한 설비 변경", "The last 7 days of harvests, alerts and allowed changes")} verb={L("열기", "Open")} onClick={props.onReport} />
                <OpenRow name={L("운영 기록", "Operation log")} note={L("경보, 설비 변경, 작물, 카메라, AI 상담을 날짜 순서로 봅니다.", "Alerts, equipment changes, crops, cameras and AI answers by date.")} verb={L("열기", "Open")} onClick={props.onLog} />
              </Group>
              <Group id="help">
                <OpenRow name={L("사용법", "How to use")} note={L("화면의 자리와 쓰는 순서를 차례로 봅니다.", "Walks through the screen step by step.")} verb={L("다시 보기", "Show again")} onClick={props.onTour} />
                {props.onHome && <OpenRow name={L("서비스 소개", "About")} note={L("첫 화면의 시스템 구조와 연구 설명", "The system diagram and the studies on the first page")} verb={L("열기", "Open")} onClick={props.onHome} />}
              </Group>
              {props.devTools && <div className="con-settings-tools">{props.devTools}</div>}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
