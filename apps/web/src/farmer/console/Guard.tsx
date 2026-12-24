import { Component } from "react";
import type { ReactNode } from "react";
import { FarmIcon } from "../FarmIcon";
import { L } from "../i18n";
import { isMissingFile } from "./missing-file";

type Props = {
  /** What stopped, as the person knows it: "환경 화면". */ name: string;
  /** When this changes, the part is tried again: another screen, another place. */ at?: string;
  /** Nothing of it is on screen: a fault in it leaves no message. */ quiet?: boolean;
  /** For something laid over the screen: the fault is one line at the foot, and this puts the thing away. */ onShut?: () => void;
  /** A way out beside "try again". */ onLeave?: () => void;
  /** It has the page to itself: no other screen or alert is there to go on with. */ alone?: boolean;
  /** It stands beside the work area but fills it: a fault takes that place, not a column's. */ whole?: boolean;
  children: ReactNode;
};

/**
 * Keeps a fault to the part it happened in. Without this one broken chart
 * would take the alarms and the controls down with it.
 */
export class Guard extends Component<Props, { error: unknown; tried: boolean }> {
  state: { error: unknown; tried: boolean } = { error: null, tried: false };
  static getDerivedStateFromError(error: unknown) { return { error }; }
  componentDidUpdate(before: Props) {
    if (before.at !== this.props.at && (this.state.error || this.state.tried)) this.setState({ error: null, tried: false });
  }
  render() {
    const { error, tried } = this.state, { name, quiet, onShut, onLeave, alone, whole, children } = this.props;
    if (!error) return children;
    if (quiet) return null;
    const missing = isMissingFile(error);
    // A file that did not come, or that failed once more, is asked for again only by a new page.
    const anew = missing || tried;
    const again = () => (anew ? window.location.reload() : this.setState({ error: null, tried: true }));
    const againText = anew ? L("새로 고침", "Reload") : L("다시 열기", "Try again");
    if (onShut) return (
      <div className="con-notice con-fault-line" role="alert">
        <p><b>{L(`${name}을 열지 못했습니다.`, `${name} could not be opened.`)}</b> {anew ? L("새로 고치면 이 화면에서 이어집니다.", "Reloading brings you back to this screen.") : L("다른 화면은 그대로 쓸 수 있습니다.", "Everything else still works.")}</p>
        <button type="button" className="con-btn" onClick={again}>{againText}</button>
        <button type="button" className="con-btn is-icon" aria-label={L("닫기", "Close")} title={L("닫기", "Close")} onClick={onShut}><FarmIcon name="close" /></button>
      </div>
    );
    return (
      <div className={whole ? "con-fault is-whole" : "con-fault"} role="alert">
        <strong>{missing ? L("화면 파일을 받지 못했습니다", "This screen's file did not arrive") : L(`${name}을 표시하지 못했습니다`, `${name} could not be shown`)}</strong>
        <p>{missing
          ? L("새 버전이 올라왔거나 연결이 잠시 끊겼습니다. 새로 고치면 지금 화면에서 이어집니다.", "A new version is out, or the connection dropped for a moment. Reloading brings you back to this screen.")
          : tried ? L("다시 열어도 같은 오류가 납니다. 새로 고치면 지금 화면에서 이어집니다.", "It failed again. Reloading brings you back to this screen.")
          : [alone ? "" : L("다른 화면과 경보는 그대로 쓸 수 있습니다.", "The other screens and the alerts still work."), L("받은 값과 기록은 바뀌지 않았습니다.", "No reading or record was changed.")].join(" ").trim()}</p>
        <span>
          <button type="button" className="con-btn is-main" onClick={again}>{againText}</button>
          {onLeave && <button type="button" className="con-btn" onClick={onLeave}>{L("현황으로", "Back to the overview")}</button>}
        </span>
        <details><summary>{L("자세한 오류", "Error details")}</summary><code>{error instanceof Error ? `${error.name}: ${error.message}` : String(error)}</code></details>
      </div>
    );
  }
}
