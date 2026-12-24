/**
 * What typed words find. Letters are compared and nothing is guessed: spaces
 * do not count, a syllable still being typed counts as far as it goes, first
 * consonants stand for their syllables ("ㅎㄱㅍ" finds "환기팬"), and a place may
 * stand before or after a thing's name ("B구역 냉각기"). No browser is needed,
 * so all of it is tested as plain functions.
 */
export type Range = [from: number, to: number];

/** A text as it is compared: letters and figures only, each remembering where it stood in the text shown. */
export type Plain = { raw: string; text: string; at: number[] };

const JAMO = /[ㄱ-ㅎㅏ-ㅣ]/;
const LETTER = /[\p{L}\p{N}]/u;

export function plain(value: string): Plain {
  const raw = value.normalize("NFC");
  const at: number[] = [];
  let text = "", i = 0;
  for (const ch of raw) {
    // Small figures and full-width letters become plain ones ("CO₂" is "co2"); a lone consonant stays what was typed.
    for (const c of JAMO.test(ch) ? ch : ch.normalize("NFKC").toLowerCase()) {
      if (!LETTER.test(c)) continue;
      text += c;
      for (let k = 0; k < c.length; k += 1) at.push(i);
    }
    i += ch.length;
  }
  return { raw, text, at };
}

const INITIALS = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
const FINALS = ["", "ㄱ", "ㄲ", "ㄱㅅ", "ㄴ", "ㄴㅈ", "ㄴㅎ", "ㄷ", "ㄹ", "ㄹㄱ", "ㄹㅁ", "ㄹㅂ", "ㄹㅅ", "ㄹㅌ", "ㄹㅍ", "ㄹㅎ", "ㅁ", "ㅂ", "ㅂㅅ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"];
/** A Korean keyboard joins two consonants typed in a row into one letter. */
const JOINED: Record<string, string> = { ㄳ: "ㄱㅅ", ㄵ: "ㄴㅈ", ㄶ: "ㄴㅎ", ㄺ: "ㄹㄱ", ㄻ: "ㄹㅁ", ㄼ: "ㄹㅂ", ㄽ: "ㄹㅅ", ㄾ: "ㄹㅌ", ㄿ: "ㄹㅍ", ㅀ: "ㄹㅎ", ㅄ: "ㅂㅅ" };
const FIRST = 0xac00, COUNT = 11172;
/** A syllable's place in the table of all of them, or -1 for anything else. */
const syllable = (ch: string) => { const n = ch.charCodeAt(0) - FIRST; return n >= 0 && n < COUNT ? n : -1; };

/**
 * The spellings a query stands for while it is typed: as it is, and with the
 * last syllable's final consonant moved on to the next one, because a Korean
 * keyboard shows "환깊" for a moment on the way to "환기팬".
 */
function spellings(text: string): string[] {
  const base = [...text].map((c) => JOINED[c] ?? c).join("");
  const n = syllable(base.slice(-1) || " ");
  if (n < 0 || n % 28 === 0) return [base];
  const final = FINALS[n % 28], kept = final.length > 1 ? FINALS.indexOf(final[0]) : 0;
  return [base, base.slice(0, -1) + String.fromCharCode(FIRST + n - (n % 28) + kept) + final.slice(-1)];
}

function same(typed: string, stands: string, last: boolean): boolean {
  if (typed === stands) return true;
  const s = syllable(stands);
  if (s < 0) return false;
  if (INITIALS.includes(typed)) return INITIALS[Math.floor(s / 588)] === typed;
  const t = syllable(typed);
  return last && t >= 0 && t % 28 === 0 && t === s - (s % 28);
}

const script = (c: string) => (/[0-9]/.test(c) ? 0 : /[a-z]/.test(c) ? 1 : 2);
/** True where a word begins: at the front, after a space or a mark, or where letters turn into figures. */
function startsWord(p: Plain, i: number): boolean {
  return i === 0 || p.at[i] > p.at[i - 1] + 1 || script(p.text[i]) !== script(p.text[i - 1]);
}

/**
 * Where a query stands in a name, and how well: 0 the whole name, 1 its front,
 * 2 its last word (the thing itself in Korean: "근권 냉각기"), 2.3 the front of
 * another word, 3 inside a word. Half a step is added when the match rests on
 * first consonants or an unfinished syllable.
 */
export type Found = { from: number; to: number; rank: number };

export function find(query: string, hay: Plain): Found | null {
  if (!query || !hay.text) return null;
  const consonants = [...query].every((c) => JAMO.test(c));
  const short = /^[a-z]{1,3}$/.test(query);
  let best: Found | null = null;
  for (const typed of spellings(query)) {
    for (let i = 0; i + typed.length <= hay.text.length; i += 1) {
      let loose = false, ok = true;
      for (let k = 0; ok && k < typed.length; k += 1) {
        ok = same(typed[k], hay.text[i + k], k === typed.length - 1);
        if (ok && typed[k] !== hay.text[i + k]) loose = true;
      }
      if (!ok) continue;
      const end = i + typed.length === hay.text.length, starts = startsWord(hay, i);
      // "7" is not in "17", "ec" is not in "effect", and first consonants only count from the front of a word.
      if (!starts && (consonants || short || script(typed[0]) === 0)) continue;
      const rank = (i === 0 ? (end ? 0 : 1) : starts ? (end ? 2 : 2.3) : 3) + (loose ? 0.5 : 0);
      if (!best || rank < best.rank) best = { from: i, to: i + typed.length, rank };
    }
  }
  return best;
}

/** Where a query stands as a word of its own: "a" in "Zone A" and not in "Air", "1" in "1단" and not in "17번". */
function alone(query: string, hay: Plain, after = 0): Pick<Found, "from" | "to"> | null {
  for (let i = hay.text.indexOf(query, after); i >= 0; i = hay.text.indexOf(query, i + 1)) {
    const to = i + query.length;
    if (startsWord(hay, i) && (to === hay.text.length || startsWord(hay, to))) return { from: i, to };
  }
  return null;
}

/** The part of the text shown that a match covers. */
const shown = (hay: Plain, f: Pick<Found, "from" | "to">): Range => [hay.at[f.from], hay.at[f.to - 1] + 1];

/** Anything the box can find: a name, other names for it, where it is, and longer text looked through last. */
export type Searchable = {
  id: string;
  group: string;
  label: string;
  /** Other names people use for it. */
  names?: string[];
  /** Printed beside the name. */
  where?: string;
  /** The place in the forms people type ("B구역", "B"), which may stand before or after a name. */
  places?: string[];
  /** Words that ask for everything of its kind ("설비", "경보"), and for what it is doing or when it was ("수동", "어제"). */
  kinds?: string[];
  /** Longer text, such as a guide's summary. */
  text?: string;
  /** Printed at the end of the row. It is not looked through itself, but one of the other names may stand in it ("고추냉이 8포기"). */
  state?: string;
  /** Found only when named in full: an empty tier. */
  quiet?: boolean;
};
export type Hit<T extends Searchable = Searchable> = { item: T; rank: number; label: Range[]; where: Range[]; state: Range[]; text: Range[] };

export type Prepared<T extends Searchable = Searchable> = { item: T; label: Plain; names: Plain[]; where: Plain; places: Plain[]; kinds: Plain[]; text: Plain };
export function prepare<T extends Searchable>(items: readonly T[]): Prepared<T>[] {
  return items.map((item) => ({
    item, label: plain(item.label), names: (item.names ?? []).map(plain), where: plain(item.where ?? ""),
    places: (item.places ?? []).map(plain), kinds: (item.kinds ?? []).map(plain), text: plain(item.text ?? ""),
  }));
}

/**
 * Where the matches that are not one word's own (find) rank. Before a part of
 * a name: all of a kind, and several words that begin a name just as typed.
 * After it: a kind left unfinished, things in the place asked for, a faint
 * match, a word in the longer text.
 */
const KIND = 0.6, BEGINS = 0.8, UNFINISHED = 4, PLACE_ONLY = 5, FAINT = 5.5, IN_TEXT = 6;

/**
 * How well a word names a thing: by the name shown, then by its other names.
 * Those are not in the row, so a letter or two of one is not enough: "ai" only
 * begins "air temperature", a faint match where "ec" is all of a name, and
 * "물" inside "작물" is none at all.
 */
function named(q: string, e: Prepared): number | null {
  const own = find(q, e.label)?.rank ?? Infinity, short = /^[a-z]{1,2}$/.test(q);
  const other = Math.min(Infinity, ...e.names.map((n) => {
    const rank = find(q, n)?.rank ?? Infinity;
    return short && rank > 0 ? FAINT + rank / 20 : q.length < 2 && rank >= 3 ? Infinity : rank + 0.05;
  }));
  const best = Math.min(own, other);
  return Number.isFinite(best) ? best : null;
}

/** Asked for by its kind: "센서", and "sensor" as well as "sensors". It may be left unfinished once enough of it is there, and among other words at any time. */
function ofKind(q: string, e: Prepared, among: boolean): number | null {
  if (e.kinds.some((k) => k.text === q || k.text === `${q}s` || q === `${k.text}s`)) return KIND;
  if (!among && q.length <= (/^[a-z]+$/.test(q) ? 3 : 1)) return null;
  return e.kinds.some((k) => (find(q, k)?.rank ?? Infinity) < 2) ? UNFINISHED : null;
}

/** The query split at the place it carries at its front or its back: "b구역냉각기" is "b구역" and "냉각기". */
function placed(query: Plain, e: Prepared): { place: string; rest: string }[] {
  const out: { place: string; rest: string }[] = [];
  for (const { text } of e.places) {
    const n = text.length, total = query.text.length;
    if (!n || total <= n) continue;
    // One letter is a place only when it stands alone: "b 냉각기", not the first letter of "bed".
    const apart = (at: number) => n > 1 || startsWord(query, at);
    if (query.text.startsWith(text) && apart(n)) out.push({ place: text, rest: query.text.slice(n) });
    if (query.text.endsWith(text) && apart(total - n)) out.push({ place: text, rest: query.text.slice(0, total - n) });
  }
  return out;
}

/**
 * A word of the query. A place is one word, however many it takes to say it
 * ("zone a", "a 구역"), and so is a day or an hour ("12.20"). It is meant
 * whole, as every figure is. A small figure by itself is the number of a bed
 * or a tier, not a part of an hour or of how long something took.
 */
type Word = Plain & { whole: boolean; number: boolean };
function wordsOf(query: string, places: ReadonlySet<string>): Word[] {
  const out: Plain[] = [];
  for (const w of query.split(/(?:(?<!\d)[.:]|[.:](?!\d)|[^\p{L}\p{N}.:])+/u).map(plain)) {
    const last = out.at(-1);
    if (last && places.has(last.text + w.text)) out[out.length - 1] = plain(`${last.raw} ${w.raw}`);
    else if (w.text) out.push(w);
  }
  return out.map((w) => ({ ...w, whole: places.has(w.text) || /^\d+$/.test(w.text), number: /^\d{1,2}$/.test(w.raw) }));
}

/** Figures by themselves stand in the order they were typed: "17-4" is in "17번 베드 4단, 11.23", and not in "4번 베드 1단, 11.17". */
function inOrder(words: Word[], hay: Plain): boolean {
  let after = 0;
  return words.every((w) => { const f = alone(w.text, hay, after); if (f) after = f.to; return !!f; });
}

function rankOf(query: Plain, words: Word[], e: Prepared): number | null {
  const q = query.text, own = named(q, e);
  // Asked for a place alone, everything in it is as good as the next, whether or not its name repeats the place.
  if (own !== 0 && e.places.some((p) => p.text === q)) return e.item.quiet ? null : PLACE_ONLY;
  const ranks: number[] = [], figures = words.length > 1 && /^\d+$/.test(q), number = words.length === 1 && words[0].number;
  const numbered = (w: Word) => e.places.some((p) => alone(w.text, p));
  const add = (rank: number | null, more = 0) => { if (rank !== null) ranks.push(rank + more); };
  add(own);
  if (words.length > 1 && own !== null && own < 2) add(BEGINS);
  for (const { rest } of placed(query, e)) add(named(rest, e), 0.02);
  if (number) { if (numbered(words[0])) add(PLACE_ONLY, 0.2); }
  else add(ofKind(q, e, false));
  if (words.length > 1) {
    // Several words in any order: each must name the thing or say where it is, or at last stand in its longer text.
    let worst = 0, thing = false, read = false, all = true;
    for (const w of words) {
      const name = !w.whole || [e.label, ...e.names].some((h) => alone(w.text, h)) ? named(w.text, e) : null;
      const at = figures ? !!alone(w.text, e.where)
        : w.number ? numbered(w)
        : w.whole ? e.places.some((p) => p.text === w.text) || !!alone(w.text, e.where)
        : e.places.some((p) => (find(w.text, p)?.rank ?? 9) < 2) || (find(w.text, e.where)?.rank ?? 9) < 3;
      const kind = w.whole ? null : ofKind(w.text, e, true);
      if (name === null && !at && kind === null) {
        if (w.text.length < 2 || !find(w.text, e.text)) { all = false; break; }
        read = true;
        continue;
      }
      if (!at) { worst = Math.max(worst, Math.min(name ?? Infinity, kind ?? Infinity)); thing = true; }
    }
    if (all && read) ranks.push(IN_TEXT + 0.5);
    else if (all && thing) ranks.push(worst + 0.3);
    else if (all && (!figures || inOrder(words, e.where))) ranks.push(PLACE_ONLY + 0.3);
  }
  if (q.length > 1 && !figures && !number && e.where.text) { const f = find(q, e.where); if (f && f.rank < 3) add(PLACE_ONLY, 0.2); }
  if (q.length > 1 && e.text.text) { const f = find(q, e.text); if (f) ranks.push(IN_TEXT + f.rank / 10); }
  if (!ranks.length) return null;
  const best = Math.min(...ranks);
  return e.item.quiet && best >= KIND ? null : best;
}

/** Overlapping or touching ranges as one, in reading order. */
export function merged(ranges: Range[]): Range[] {
  const out: Range[] = [];
  for (const [a, b] of [...ranges].sort((x, y) => x[0] - y[0])) {
    const last = out.at(-1);
    if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
}

/** The letters of a shown text that the query touched: all of it at once, or each of its words. */
function touched(whole: string[], words: Word[], hay: Plain): Range[] {
  for (const q of whole) { const f = find(q, hay); if (f) return [shown(hay, f)]; }
  return merged(words.flatMap((w) => { const f = alone(w.text, hay) ?? (w.whole ? null : find(w.text, hay)); return f ? [shown(hay, f)] : []; }));
}

/**
 * The crop of a bed and what a machine is doing are printed at the end of the
 * row, so that is where the match is shown when the name and the place do not
 * have it. Figures there are values: "4" finds bed 4 and leaves "24포기" plain.
 */
function inState(whole: string[], words: Word[], e: Prepared): Range[] {
  const state = e.item.state ?? "", left = words.filter((w) => !find(w.text, e.label) && !find(w.text, e.where));
  if (!state || !left.length) return [];
  return merged([...e.names, ...e.kinds].flatMap((name) => {
    const from = /\p{L}/u.test(name.raw) ? state.indexOf(name.raw) : -1;
    return from < 0 ? [] : touched(left.length === words.length ? whole : [], left, name).map(([a, b]): Range => [a + from, b + from]);
  }));
}

/** Everything the query finds, best first; things equally good keep the order they were given in. */
export function search<T extends Searchable>(entries: readonly Prepared<T>[], query: string): Hit<T>[] {
  const q = plain(query);
  if (!q.text) return [];
  const words = wordsOf(query, new Set(entries.flatMap((e) => e.places.map((p) => p.text)).filter(Boolean)));
  const hits: (Hit<T> & { order: number })[] = [];
  entries.forEach((e, order) => {
    const rank = rankOf(q, words, e);
    if (rank === null) return;
    const at = placed(q, e);
    hits.push({
      item: e.item, rank, order,
      label: touched([q.text, ...at.map((p) => p.rest)], words, e.label),
      where: touched([q.text, ...at.map((p) => p.place)], words, e.where),
      state: inState([q.text, ...at.map((p) => p.rest)], words, e),
      // The longer text is only shown when it is the reason the thing was found, and then for the words the name does not have.
      text: rank >= IN_TEXT ? touched([q.text], words.filter((w) => !find(w.text, e.label)), e.text) : [],
    });
  });
  hits.sort((a, b) => a.rank - b.rank || a.order - b.order);
  // "ai" opens the advisor and does not list the air as well; "fa", which nothing in sight has, is on its way to "fan".
  return hits.length && hits[0].rank < FAINT ? hits.filter((h) => h.rank < FAINT || h.rank >= IN_TEXT) : hits;
}

export type HitGroup<T extends Searchable = Searchable> = { id: string; hits: Hit<T>[]; /** Found but not listed until asked for. */ more: number };

/** How sure a match is: the whole name, all of a kind or the front of a name in several words, a part of a name or the place, the longer text. */
const sure = (rank: number) => (rank < KIND ? 0 : rank < 1 ? 1 : rank < IN_TEXT ? 2 : 3);

/**
 * The hits under their heads. A group that has the very thing asked for comes
 * first. Where only a part of a name matches, the groups keep one fixed order,
 * so the farm's own things are not pushed down by a guide whose title happens
 * to begin with the word. A group lists a few and offers the rest, unless only
 * one more is left, which it simply lists.
 */
export function grouped<T extends Searchable>(hits: readonly Hit<T>[], order: readonly string[], limit: (group: string) => number, open: ReadonlySet<string> = new Set()): HitGroup<T>[] {
  const by = new Map<string, Hit<T>[]>();
  for (const h of hits) { const list = by.get(h.item.group); if (list) list.push(h); else by.set(h.item.group, [h]); }
  const place = (id: string) => { const i = order.indexOf(id); return i < 0 ? order.length : i; };
  return [...by]
    .sort(([a, x], [b, y]) => sure(x[0].rank) - sure(y[0].rank) || place(a) - place(b))
    .map(([id, list]) => {
      const max = open.has(id) || list.length <= limit(id) + 1 ? list.length : limit(id);
      return { id, hits: list.slice(0, max), more: list.length - max };
    });
}

/** A text cut into its matched and unmatched parts, for printing the match in bold. */
export function marked(text: string, ranges: readonly Range[]): { text: string; hit: boolean }[] {
  const out: { text: string; hit: boolean }[] = [];
  let at = 0;
  for (const [a, b] of ranges) {
    if (a > at) out.push({ text: text.slice(at, a), hit: false });
    if (b > a) out.push({ text: text.slice(a, b), hit: true });
    at = Math.max(at, b);
  }
  if (at < text.length) out.push({ text: text.slice(at), hit: false });
  return out;
}

/** A long text around its first match, so the reason for the match is in view. */
export function excerpt(text: string, ranges: readonly Range[], length = 64): { text: string; ranges: Range[] } {
  const first = ranges[0];
  const from = !first || first[1] <= length ? 0 : Math.max(0, first[0] - Math.floor(length / 3));
  const cut = from > 0 ? "…" : "";
  const part = text.slice(from, from + Math.max(length, first ? first[1] - from : 0));
  const tail = from + part.length < text.length ? "…" : "";
  return {
    text: `${cut}${part}${tail}`,
    ranges: ranges.flatMap(([a, b]): Range[] => (a >= from && b <= from + part.length ? [[a - from + cut.length, b - from + cut.length]] : [])),
  };
}

/* ------------------------------------------- when nothing is found */

/** Words that ask for what the box does with anything it lists. */
const VERBS = /(?:^|\s)(?:열기|보기|찾기|(?:보여|열어|찾아)\s?줘|open|show|view|see|find)(?=\s|$)/gi;
/**
 * The question without what nothing is called by: without its verb ("설정
 * 열기"), and then without its number ("카메라 2", where cameras have names).
 * Leaving the number out answers another question, so whoever lists that
 * answer says so.
 */
export function looser(query: string): { text: string; number: boolean }[] {
  const tidy = (text: string) => text.replace(/\s+/g, " ").trim();
  const verbless = tidy(query.replace(VERBS, " ")), unnumbered = tidy(verbless.replace(/(?<![A-Za-z])\d+\s*(?:번째|번|호기|호)?/g, " "));
  return [...(verbless !== tidy(query) ? [{ text: verbless, number: false }] : []), ...(unnumbered !== verbless ? [{ text: unnumbered, number: true }] : [])].filter((q) => plain(q.text).text);
}

/** The Korean letter each key of a two-set keyboard gives. */
const KEYS: Record<string, string> = {
  q: "ㅂ", w: "ㅈ", e: "ㄷ", r: "ㄱ", t: "ㅅ", y: "ㅛ", u: "ㅕ", i: "ㅑ", o: "ㅐ", p: "ㅔ", a: "ㅁ", s: "ㄴ", d: "ㅇ", f: "ㄹ", g: "ㅎ", h: "ㅗ", j: "ㅓ", k: "ㅏ", l: "ㅣ",
  z: "ㅋ", x: "ㅌ", c: "ㅊ", v: "ㅍ", b: "ㅠ", n: "ㅜ", m: "ㅡ", Q: "ㅃ", W: "ㅉ", E: "ㄸ", R: "ㄲ", T: "ㅆ", O: "ㅒ", P: "ㅖ",
};
const MEDIALS = ["ㅏ", "ㅐ", "ㅑ", "ㅒ", "ㅓ", "ㅔ", "ㅕ", "ㅖ", "ㅗ", "ㅗㅏ", "ㅗㅐ", "ㅗㅣ", "ㅛ", "ㅜ", "ㅜㅓ", "ㅜㅔ", "ㅜㅣ", "ㅠ", "ㅡ", "ㅡㅣ", "ㅣ"];
/** The letters a character is typed with, one for each key: "환" is ㅎ, ㅗ, ㅏ, ㄴ, and "g" is ㅎ. */
function keyed(c: string): string[] {
  const n = syllable(c), lone = MEDIALS[c.charCodeAt(0) - "ㅏ".charCodeAt(0)];
  if (n >= 0) return [INITIALS[Math.floor(n / 588)], ...MEDIALS[Math.floor((n % 588) / 28)], ...FINALS[n % 28]];
  return [...(lone ?? JOINED[c] ?? KEYS[c] ?? KEYS[c.toLowerCase()] ?? c)];
}

/**
 * What the same keys give on a Korean keyboard: "ghksrlvos" is "환기팬", and so
 * is "ghkㄴ기팬", begun before the box could take Korean. Used only when the
 * letters as typed find nothing, for a shared computer left in the other
 * language. Null when the keys make no Korean.
 */
export function onKoreanKeys(query: string): string | null {
  let made = false, broken = false;
  const out = query.trim().normalize("NFC").replace(/[A-Za-zㄱ-ㅎㅏ-ㅣ가-힣]+/g, (word) => {
    if (!/[A-Za-z]/.test(word)) return word;
    const letters = [...word].flatMap(keyed);
    const vowel = (i: number) => i < letters.length && !INITIALS.includes(letters[i]);
    let text = "", i = 0;
    while (i < letters.length) {
      if (vowel(i)) { broken = true; return word; }
      if (!vowel(i + 1)) { text += letters[i]; i += 1; continue; }
      const first = INITIALS.indexOf(letters[i]);
      const pair = vowel(i + 2) ? MEDIALS.indexOf(letters[i + 1] + letters[i + 2]) : -1;
      const medial = pair >= 0 ? pair : MEDIALS.indexOf(letters[i + 1]);
      i += pair >= 0 ? 3 : 2;
      let run = 0;
      while (i + run < letters.length && !vowel(i + run)) run += 1;
      // Before another vowel the last consonant opens the next syllable; the ones left close this one.
      const free = i + run < letters.length ? run - 1 : run;
      const take = [2, 1].find((n) => n <= free && FINALS.includes(letters.slice(i, i + n).join(""))) ?? 0;
      text += String.fromCharCode(FIRST + first * 588 + medial * 28 + FINALS.indexOf(letters.slice(i, i + take).join("")));
      i += take;
    }
    made = true;
    return text;
  });
  return made && !broken ? out : null;
}
