import type { KeyboardEvent } from "react";
import type { ReadingMark } from "../book-text";
import { FarmIcon } from "../FarmIcon";
import { count as number } from "../formats";
import { getLang, L } from "../i18n";
import type { EntryStats, LibraryEntry } from "../library-entries";
import { addressTail, kindWord, lengthWord, partsWord, plainTitle, plainWords, startsDown } from "./library-model";
import type { GuideSort, Shelf, ShelfKey } from "./library-model";
import { tongueOf } from "./tongue";

/** The readers ask for it by the name it had when only Korean words on the English screen were marked. */
export { tongueOf as korean } from "./tongue";

const shelfName = (key: ShelfKey, n: number, counted: boolean) => {
  const count = number(n);
  if (!counted) return L(`자료 ${count}개`, `Guides, ${count}`);
  if (key === "waiting") return L(`확인을 기다리는 자료 ${count}개`, `Waiting for a check, ${count}`);
  if (key === "growing") return L(`재배 내용이 있는 자료 ${count}개`, `On growing, ${count}`);
  return L(`재배 내용이 적은 자료 ${count}개`, `Little on growing, ${count}`);
};

/**
 * The catalogue: one line a guide, sorted by its column heads like a printed
 * list of holdings. Guides that say little about growing stand on a shelf of
 * their own, closed until asked for. A whole line opens its guide; the up and
 * down keys walk the names.
 */
export function GuideTable({ shelves, statsOf, counted, layout, openId, sort, reversed, onSort, thinOpen, onThin, thinFixed, alike, places, onOpen }: {
  shelves: Shelf[];
  statsOf: (e: LibraryEntry) => EntryStats;
  /** The answers' citation counts arrived; without them the column says nothing. */
  counted: boolean;
  /** Wide lists give the issuer a column; a phone keeps the name and the count. */
  layout: "phone" | "plain" | "wide";
  openId: string | null;
  sort: GuideSort;
  reversed: boolean;
  onSort: (sort: GuideSort) => void;
  thinOpen: boolean;
  onThin: (open: boolean) => void;
  /** Filtering or searching: every match is shown, whichever shelf it stands on. */
  thinFixed: boolean;
  /** Guides whose lines would read the same: the end of their address tells them apart. */
  alike: Set<string>;
  /** Where each guide was last left. */
  places: Map<string, ReadingMark>;
  onOpen: (entry: LibraryEntry) => void;
}) {
  const phone = layout === "phone", wide = layout === "wide";
  const span = phone ? 2 : wide ? 6 : 5;
  const head = (key: GuideSort, label: string, className = "") => {
    // A phone sorts with the picker above the list; its column heads are words only.
    if (phone) return <th scope="col" className={className || undefined}>{label}</th>;
    const on = sort === key;
    const down = startsDown(key) !== reversed;
    return (
      <th scope="col" className={className || undefined} aria-sort={on ? (down ? "descending" : "ascending") : undefined}>
        <button type="button" onClick={() => onSort(key)}>{label}{on && <FarmIcon name={down ? "down" : "up"} />}</button>
      </th>
    );
  };
  function walk(e: KeyboardEvent<HTMLTableElement>) {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key) || !(e.target as Element).matches("[data-guide]")) return;
    const names = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-guide]")];
    const at = names.indexOf(e.target as HTMLElement);
    const next = e.key === "Home" ? 0 : e.key === "End" ? names.length - 1 : at + (e.key === "ArrowDown" ? 1 : -1);
    if (!names[next]) return;
    e.preventDefault();
    names[next].focus();
  }
  const single = shelves.length === 1 && shelves[0].key !== "waiting";
  return (
    <table className={`con-table con-library-table is-${layout}`} onKeyDown={walk}>
      <caption className="con-sr">{L("자료 목록", "List of guides")}</caption>
      <colgroup>
        {!phone && <col className="is-kind" />}
        <col />
        {wide && <col className="is-issuer" />}
        {!phone && <col className="is-year" />}
        {!phone && <col className="is-length" />}
        <col className="is-cited" />
      </colgroup>
      <thead>
        <tr>
          {!phone && head("kind", L("종류", "Kind"))}
          {head("name", L("제목", "Title"))}
          {wide && head("issuer", L("낸 곳", "Issuer"))}
          {!phone && head("year", L("낸 해", "Year"), "is-num")}
          {!phone && head("length", L("분량", "Length"), "is-num")}
          {head("cited", L("AI 인용", "AI cited"), "is-num")}
        </tr>
      </thead>
      {shelves.map((shelf) => {
        const folds = shelf.key === "thin" && !single && !thinFixed;
        const open = !folds || thinOpen;
        return (
          <tbody key={shelf.key}>
            <tr className="con-table-group">
              <th colSpan={span} scope="rowgroup">
                {folds ? (
                  <button type="button" className="con-library-fold" aria-expanded={thinOpen} onClick={() => onThin(!thinOpen)}>
                    {shelfName(shelf.key, shelf.guides.length, counted)}<FarmIcon name={thinOpen ? "up" : "down"} />
                  </button>
                ) : shelfName(shelf.key, shelf.guides.length, counted)}
                {shelf.key === "waiting" && <small>{L("확인하기 전에는 답변에 쓰지 않습니다.", "Answers do not use them until checked.")}</small>}
                {shelf.key === "thin" && open && <small>{L("성분, 약리, 관광 등 다른 이야기를 담은 자료입니다. AI 상담은 이 자료도 찾습니다.", "Chemistry, medicine, tourism and the like. The AI advisor still searches them.")}</small>}
              </th>
            </tr>
            {open && shelf.guides.map((e) => (
              <GuideRow key={e.id} entry={e} stats={statsOf(e)} counted={counted} layout={layout} open={e.id === openId} twin={alike.has(e.id)} place={e.parts > 1 ? places.get(e.id) ?? null : null} onOpen={() => onOpen(e)} />
            ))}
          </tbody>
        );
      })}
    </table>
  );
}

function GuideRow({ entry: e, stats, counted, layout, open, twin, place, onOpen }: {
  entry: LibraryEntry;
  stats: EntryStats;
  counted: boolean;
  layout: "phone" | "plain" | "wide";
  open: boolean;
  twin: boolean;
  place: ReadingMark | null;
  onOpen: () => void;
}) {
  const phone = layout === "phone", wide = layout === "wide";
  const name = plainTitle(e.title);
  const under = [phone ? kindWord(e.evidenceClass) : null, wide || !e.issuer ? null : plainWords(e.issuer), phone ? e.year : null, phone ? lengthWord(e, stats.chars) : null, twin ? addressTail(e.url) : null].filter(Boolean).join(", ");
  const tags: [string, string][] = [];
  if (e.state === "needs_review") tags.push([L("검토 대기", "To check"), "is-warn"]);
  if (e.state === "paused") tags.push([L("답변에 안 씀", "Not used"), ""]);
  if (e.state === "active" && e.pausedParts > 0) tags.push([L(`${partsWord(e, e.pausedParts)} 안 씀`, `${partsWord(e, e.pausedParts)} not used`), ""]);
  if (e.status === "working") tags.push([L("준비 중", "Being prepared"), ""]);
  if (e.status === "failed") tags.push([L("준비 실패", "Not prepared"), "is-danger"]);
  if (e.owned) tags.push([L("우리 농장이 올림", "Added by this farm"), "is-info"]);
  else if (e.scope === "private") tags.push([L("농장 전용", "Farm only"), "is-info"]);
  return (
    <tr className={`is-link ${open ? "is-selected" : ""}`} onClick={onOpen}>
      {!phone && <td>{kindWord(e.evidenceClass)}</td>}
      <th scope="row">
        <button type="button" data-guide={e.id} aria-current={open || undefined}>
          <span className="con-library-name" lang={tongueOf(name)} title={name}>{name}</span>
          {(under || place) && (
            <span className="con-library-under" lang={tongueOf(under)} title={under || undefined}>
              {place && <b lang={getLang()}>{L(`읽던 곳 ${place.part}`, `Left at ${place.part}`)}</b>} {under}
            </span>
          )}
        </button>
        {tags.length > 0 && <span className="con-library-tags">{tags.map(([word, tone]) => <span key={word} className={`con-tag ${tone}`}>{word}</span>)}</span>}
      </th>
      {wide && <td className="con-library-issuer" lang={tongueOf(e.issuer)} title={e.issuer ? plainWords(e.issuer) : undefined}>{e.issuer ? plainWords(e.issuer) : ""}</td>}
      {!phone && <td className="is-num">{e.year ?? ""}</td>}
      {!phone && <td className="is-num">{lengthWord(e, stats.chars)}</td>}
      <td className={`is-num con-library-cited ${stats.cited ? "is-on" : ""}`}>
        {counted ? number(stats.cited) : ""}
      </td>
    </tr>
  );
}
