import { useId, useLayoutEffect, useRef, useState } from "react";
import { FarmIcon } from "../FarmIcon";
import { L } from "../i18n";
import { useFocusReturn, useKeysWithin, useSetAside } from "./finder-window";
import { shortcutTable, singleKeysOff } from "./shortcuts";
import type { Shortcut } from "./shortcuts";
import "./charts.css";
import "./finder.css";

/** The console's keys on one card, in the order of the bar: the screens on the left, what the tools do on the right. */
export default function ShortcutHelp({ onClose }: { onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null), close = useRef<HTMLButtonElement>(null);
  const pressedOutside = useRef(false);
  const id = useId(), table = shortcutTable(), [off] = useState(singleKeysOff);
  useSetAside(root);
  useFocusReturn();
  useKeysWithin(root, onClose, true);
  useLayoutEffect(() => { close.current?.focus({ preventScroll: true }); }, []);
  const list = (group: Shortcut["group"], title: string) => (
    <section aria-labelledby={`${id}-${group}`}>
      <h3 id={`${id}-${group}`}>{title}</h3>
      <dl>
        {table.filter((s) => s.group === group).map((s) => (
          <div key={s.id} className={off && s.keys.length === 1 ? "is-off" : undefined}><dt>{s.label}</dt><dd>{s.keys.split(" ").map((k) => <kbd key={k}>{k}</kbd>)}</dd></div>
        ))}
      </dl>
    </section>
  );
  return (
    <div
      ref={root} className="con-finder con-finder-help" role="dialog" aria-modal="true" aria-labelledby={`${id}-title`}
      onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); } }}
      onPointerDown={(e) => { pressedOutside.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (pressedOutside.current && e.target === e.currentTarget) onClose(); }}
    >
      <div className="con-finder-box">
        <div className="con-finder-head">
          <h2 id={`${id}-title`}>{L("단축키", "Keyboard shortcuts")}</h2>
          <button ref={close} type="button" className="con-btn is-icon con-finder-close" aria-label={L("닫기", "Close")} title={L("닫기", "Close")} onClick={onClose}><FarmIcon name="close" /></button>
        </div>
        <div className="con-finder-scroll con-finder-card" role="region" aria-labelledby={`${id}-title`} tabIndex={0}>
          {list("screens", L("화면", "Screens"))}
          {list("tools", L("도구", "Tools"))}
        </div>
        <div className="con-finder-foot"><span>{off ? L("글자 하나로 쓰는 단축키는 설정에서 꺼 두었습니다", "Single-key shortcuts are turned off in the settings") : L("글자를 쓰는 동안에는 작동하지 않습니다", "Off while you are typing")}</span></div>
      </div>
    </div>
  );
}
