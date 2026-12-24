import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FarmId } from "../types";
import { originalArchive, originalFile } from "./assist-api";
import type { ArchiveInfo, OriginalFile, OriginalStatus } from "./assist-api";
import { findSpans } from "./book-text";
import { bring, placeIn, putBack, useHeldPlace } from "./console/library-dom";
import { findSpan, segments } from "./doc-reader";
import type { Mark } from "./doc-reader";
import { backendText, getLang, L } from "./i18n";
import { decodeText, findInPieces, isWebPart, linkWay, locateInPieces, markdownDocument, rangeParts, runsScript, similarInPieces } from "./original-view";
import type { PieceRange } from "./original-view";
import type { Highlight, Jump } from "./original-types";
import { stamp } from "./time-format";

const PdfDocument = lazy(() => import("./PdfDocument").then((m) => ({ default: m.PdfDocument })));
const isWebPage = (type: string | null | undefined) => !!type && /^(text\/html|application\/xhtml\+xml)/i.test(type);
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export type ViewerProps = {
  farmId: FarmId;
  documentId: string;
  status: OriginalStatus;
  /** Where the document was published: a web page's pictures and styles load from there. */
  sourceUrl: string | null;
  highlights: Highlight[];
  /** Where to open: a PDF page. */
  focusPage?: number | null;
  jump?: Jump | null;
  zoom?: number;
  query?: string;
  hit?: number;
  /** How many times the words looked for appear, and which of those comes first in the sentence the original was opened at. */
  onFound?: (count: number, inQuote?: number | null) => void;
  onPage?: (page: number) => void;
  /**
   * Which of the highlights the original holds and are marked, in their order (a summary or translation is not found),
   * and which of those not found were marked as the same content in other words (a guide kept as a summary).
   */
  onMarked?: (located: boolean[], similar?: boolean[]) => void;
  /** The original could not be shown: the reader says so and shows the extracted text instead. `why` is the server's own word on it, when it gave one. */
  onFail: (why: string) => void;
};

/**
 * What the server said of a file it did not give, when it can be said in the
 * reader's language; nothing for a lost connection or a file that cannot be
 * read, whose errors are not for the reader.
 */
const serverWord = (e: unknown) => {
  const { status, message = "" } = (e ?? {}) as { status?: number; message?: string };
  const said = status && !/^HTTP /.test(message) ? backendText(message) : "";
  return /[가-힣]/.test(said) === (getLang() === "ko") ? said : "";
};

/**
 * A guide's original file, drawn by what it is: a PDF page by page, a web page
 * as it was published, a JATS article set as an article, a Word document with
 * its own layout, a Markdown document (a farm's own procedure) set as an
 * article, a text file as it is. What brings markup or styles of its own is
 * drawn in a sandboxed frame, where nothing it holds runs or reaches the
 * console. The passages the AI used are marked in it, words can be looked for
 * in it, and a page or passage can be brought into view.
 */
export function OriginalViewer(props: ViewerProps) {
  const { farmId, documentId, status } = props;
  const [file, setFile] = useState<OriginalFile | null>(null);
  useEffect(() => {
    let live = true;
    setFile(null);
    // A web page opens as its archive (styles, pictures and fonts inside it); the page as collected only when that cannot be made.
    const load = async (): Promise<OriginalFile> => {
      if (isWebPage(status.media_type)) {
        try {
          return await originalArchive(farmId, documentId, status.sha256);
        } catch {
          /* the page as collected */
        }
      }
      const raw = await originalFile(farmId, documentId, status.sha256);
      if (!status.media_type && isWebPage(raw.type)) return originalArchive(farmId, documentId, status.sha256).catch(() => raw);
      return raw;
    };
    load().then((f) => { if (live) setFile(f); }, (e) => { if (live) props.onFail(serverWord(e)); });
    return () => { live = false; };
  }, [farmId, documentId, status.sha256]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!file) {
    // A large file (a whole handbook) takes a few seconds over a slow line: its size is said.
    const mb = status.size ? Math.round(status.size / 1048576) : 0;
    return (
      <p className="con-empty" role="status">
        {!status.available && status.fetchable
          ? L("원문 주소에서 원본을 받는 중", "Fetching the original from where it was published")
          : isWebPage(status.media_type) && status.archived === false
            ? L("웹 페이지를 그림까지 모으는 중입니다. 처음 한 번만 30초쯤 걸립니다.", "Collecting the web page with its pictures. This takes about 30 seconds, only the first time.")
            : mb >= 5 ? L(`원본 파일(${mb}MB)을 받는 중`, `Downloading the original file (${mb} MB)`) : L("원본 파일을 여는 중", "Opening the original file")}
      </p>
    );
  }
  const type = file.type.split(";")[0].trim().toLowerCase();
  if (type === "application/pdf") {
    return (
      <Suspense fallback={<p className="con-empty" role="status">{L("원본 PDF를 펼치는 중", "Opening the original PDF")}</p>}>
        <PdfDocument bytes={file.bytes} highlights={props.highlights} focusPage={props.focusPage ?? null} jump={props.jump ?? null} zoom={props.zoom ?? 1} query={props.query ?? ""} hit={props.hit ?? 0} onFound={props.onFound} onPage={props.onPage} onMarked={props.onMarked} onFail={() => props.onFail("")} />
      </Suspense>
    );
  }
  if (type === "text/html" || type === "application/xhtml+xml") {
    return (
      <>
        {file.archive && <ArchiveNote archive={file.archive} />}
        <HtmlFrame {...props} html={decodeText(file.bytes)} />
      </>
    );
  }
  if (type === "application/jats+xml") return <HtmlFrame {...props} html={jatsToHtml(decodeText(file.bytes))} article />;
  if (type === "text/markdown") return <HtmlFrame {...props} html={markdownToHtml(decodeText(file.bytes))} article />;
  if (type === DOCX) return <DocxView {...props} bytes={file.bytes} />;
  if (type.startsWith("image/")) return <ImageView bytes={file.bytes} type={type} zoom={props.zoom ?? 1} />;
  return <TextView {...props} text={decodeText(file.bytes)} />;
}

/** What the archive is, in one line: the page as collected that day, and which of its pictures are not from that day. */
function ArchiveNote({ archive }: { archive: ArchiveInfo }) {
  const { capturedAt, fromWayback, missing } = archive;
  const day = capturedAt ? stamp(capturedAt).slice(0, 10) : null;
  return (
    <p className="con-library-quiet">{[
      day ? L(`${day}에 모은 웹 페이지입니다.`, `The web page as collected on ${day}.`) : L("모아 둔 웹 페이지입니다.", "The web page as it was collected."),
      fromWayback ? L(`그림 등 ${fromWayback}개는 인터넷 아카이브에서 가져왔습니다.`, `${fromWayback} of its pictures and styles came from the Internet Archive.`) : null,
      missing ? L(`그림 ${missing}개는 보관하지 못했습니다.`, `${missing} ${missing === 1 ? "picture" : "pictures"} could not be kept.`) : null,
    ].filter(Boolean).join(" ")}</p>
  );
}

// ------------------------------------------------------------------ marking text in a page's DOM

/** One class for every mark, in the console's own text and in an original: cited, quoted, alike, looked for. */
const MARK = "con-library-mark";

/** The text nodes under a root, in reading order (not those of styles or scripts). */
function textNodes(root: Node): Text[] {
  const doc = root.ownerDocument ?? (root as Document);
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (node.parentElement && /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TITLE)$/.test(node.parentElement.tagName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const out: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) out.push(node as Text);
  return out;
}

/** Wraps a found range in marks, one per text node it covers. */
function wrap(nodes: Text[], found: PieceRange, className: string, index?: number): HTMLElement[] {
  const marks: HTMLElement[] = [];
  // From the last node back, so an earlier node's offsets stay as they were measured.
  for (const part of rangeParts(nodes.map((n) => n.data), found).reverse()) {
    const node = nodes[part.piece];
    const doc = node.ownerDocument;
    const range = doc.createRange();
    range.setStart(node, part.from);
    range.setEnd(node, part.to);
    const mark = doc.createElement("mark");
    mark.className = className;
    if (index !== undefined) mark.dataset.find = String(index);
    range.surroundContents(mark);
    marks.unshift(mark);
  }
  return marks;
}

function unwrap(root: ParentNode, selector: string) {
  root.querySelectorAll(selector).forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
    parent.removeChild(mark);
    parent.normalize();
  });
}

/**
 * Marks the passages the AI used; returns the mark to open at (the passage opened from, else the first) and which were found.
 * A passage not found as written (a guide kept as a summary) is marked, apart, on the source sentences that say the same.
 */
function markPassages(root: ParentNode & Node, highlights: Highlight[]): { target: HTMLElement | null; located: boolean[]; similar: boolean[] } {
  unwrap(root, `mark.${MARK}:not(.is-find)`);
  let first: HTMLElement | null = null;
  let quote: HTMLElement | null = null;
  const located: boolean[] = [];
  const similar: boolean[] = [];
  for (const h of highlights) {
    // The nodes are taken again for each passage: marking the last one split some of them.
    const nodes = textNodes(root);
    const texts = nodes.map((n) => n.data);
    const found = locateInPieces(texts, h.text);
    located.push(!!found);
    let marks: HTMLElement[] = [];
    if (found) {
      marks = wrap(nodes, found, `${MARK} ${h.kind === "quote" ? "is-quote" : "is-cited"}`);
      similar.push(false);
    } else {
      const like = similarInPieces(texts, h.text);
      similar.push(like.length > 0);
      // From the last back: each wrap only splits nodes after the ones still to come.
      for (let i = like.length - 1; i >= 0; i -= 1) marks = [...wrap(nodes, like[i], `${MARK} is-like ${h.kind === "quote" ? "is-quote" : ""}`), ...marks];
    }
    first ??= marks[0] ?? null;
    if (h.kind === "quote") quote ??= marks[0] ?? null;
  }
  return { target: quote ?? first, located, similar };
}

/** Marks every place the words appear; returns how many. */
function markFound(root: ParentNode & Node, query: string): number {
  unwrap(root, `mark.${MARK}.is-find`);
  const wanted = query.trim();
  if (!wanted) return 0;
  const nodes = textNodes(root);
  const found = findInPieces(nodes.map((n) => n.data), wanted);
  // From the last back: each wrap only splits nodes after the ones still to come.
  for (let i = found.length - 1; i >= 0; i -= 1) wrap(nodes, found[i], `${MARK} is-find`, i);
  return found.length;
}

/** The first of the found words that stands in the sentence opened at, by its number. */
function foundInQuote(root: ParentNode): number | null {
  const mark = root.querySelector<HTMLElement>(`mark.${MARK}.is-quote mark.${MARK}.is-find`);
  return mark ? Number(mark.dataset.find) : null;
}

function showHit(root: ParentNode, hit: number) {
  root.querySelectorAll(`mark.${MARK}.is-findnow`).forEach((m) => m.classList.remove("is-findnow"));
  const marks = [...root.querySelectorAll<HTMLElement>(`mark.${MARK}.is-find[data-find="${hit}"]`)];
  marks.forEach((m) => m.classList.add("is-findnow"));
  bring(marks[0], "center");
}

/** Brings a passage into view without marking it (a section chosen in the contents). */
function reveal(root: ParentNode & Node, text: string) {
  const nodes = textNodes(root);
  const found = locateInPieces(nodes.map((n) => n.data), text.slice(0, 160));
  if (found) bring(nodes[found.start.piece].parentElement, "start");
}

/** Keeps a drawn document's marks with its reader: the passages, the words looked for, the one stepped to, a place jumped to. */
function useMarks(root: () => HTMLElement | null, drawn: number, { highlights, jump, query = "", hit = 0, onFound, onMarked }: ViewerProps) {
  const highlightKey = highlights.map((h) => `${h.kind}:${h.text.slice(0, 32)}`).join("|");
  useEffect(() => {
    const el = root();
    if (!drawn || !el) return;
    const { target, located, similar } = markPassages(el, highlights);
    bring(target, "center");
    onMarked?.(located, similar);
  }, [drawn, highlightKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Marked again after the passages are, so a word looked for stays on top of the passage it stands in.
  useEffect(() => {
    const el = root();
    if (drawn && el) onFound?.(markFound(el, query), foundInQuote(el));
  }, [drawn, query, highlightKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = root();
    if (drawn && el && query.trim()) showHit(el, hit);
  }, [drawn, hit, query, highlightKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Asked for before the document was drawn (it opens where the text was being read), or while it is.
  useEffect(() => {
    const el = root();
    if (drawn && el && jump?.text) reveal(el, jump.text);
  }, [drawn, jump?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
}

// ------------------------------------------------------------------ a web page or an article

const TONES = ["paper", "paper-2", "ink", "muted", "line", "line-strong", "accent", "accent-soft", "accent-ink", "on-accent", "research"] as const;
/**
 * The console's colours for a document drawn in a frame, which cannot see them
 * itself. A page published on white paper takes the light ones whatever the
 * screen is set to; an article set here takes the ones in use.
 */
function frameTones(article: boolean): [string, string][] {
  const inUse = article ? document.querySelector(".farmer-workspace") : null;
  const probe = inUse ?? Object.assign(document.createElement("div"), { className: "farmer-workspace", hidden: true });
  if (!inUse) document.body.append(probe);
  const style = getComputedStyle(probe);
  const out = TONES.map((name): [string, string] => [`--${name}`, style.getPropertyValue(`--${name}`).trim()]);
  if (!inUse) probe.remove();
  return out;
}

// A published page keeps its own look; only the marks are ours.
const FRAME_STYLE = `
mark.${MARK}{color:inherit;background:color-mix(in srgb,var(--research) 20%,transparent);border-bottom:2px solid var(--research)}
mark.${MARK}.is-quote{background:color-mix(in srgb,var(--research) 36%,transparent)}
:root.is-looked mark.${MARK}.is-quote{background:color-mix(in srgb,var(--accent) 12%,transparent);border-bottom-color:var(--accent)}
mark.${MARK}.is-like{background:color-mix(in srgb,var(--research) 8%,transparent);border-bottom:2px dashed var(--research)}
mark.${MARK}.is-find{background:var(--accent-soft);border-bottom:2px solid var(--accent);color:var(--accent-ink)}
mark.${MARK}.is-findnow{background:var(--accent);color:var(--on-accent)}
`;
const ARTICLE_STYLE = `
html{background:var(--paper)}
body.con-article{max-width:720px;margin:0;padding:24px 28px 56px;font:400 16px/1.85 "Pretendard Variable","Pretendard","Malgun Gothic","Apple SD Gothic Neo",system-ui,sans-serif;color:var(--ink);background:var(--paper);word-break:keep-all;overflow-wrap:anywhere}
.con-article p{margin:0 0 12px}
.con-article h1{font-size:20px;line-height:1.4;margin:4px 0 8px}
.con-article h2{font-size:16px;line-height:1.5;margin:28px 0 6px;padding-top:16px;border-top:1px solid var(--line)}
.con-article h3{font-size:16px;line-height:1.5;margin:20px 0 4px}
.con-article .journal,.con-article .authors{color:var(--muted);font-size:14px;line-height:1.6;margin:0}
.con-article .abstract{margin:20px 0;padding:4px 16px 8px;background:var(--paper-2)}
.con-article .abstract h2{margin-top:8px;padding-top:0;border-top:0}
.con-article figure{margin:16px 0;padding:10px 0;border:1px solid var(--line);border-width:1px 0;font-size:14px;line-height:1.7}
.con-article .rows{overflow-x:auto;margin-top:6px}
.con-article table{width:100%;border-collapse:collapse;font-size:14px;line-height:1.6;font-variant-numeric:tabular-nums}
.con-article th,.con-article td{padding:6px 12px 6px 0;border-top:1px solid var(--line);text-align:left;vertical-align:top}
.con-article sup,.con-article sub{font-size:.75em;line-height:0}
.con-article ol,.con-article ul{margin:0 0 12px;padding-left:22px}
.con-article blockquote{margin:12px 0;padding:8px 16px;background:var(--paper-2);color:var(--muted)}
.con-article pre{white-space:pre-wrap;padding:10px 12px;background:var(--paper-2);font-size:14px}
@media (max-width:599px){body.con-article{padding:16px 16px 40px}}
`;

// The desk is the console's (the frame lets it through); the pages on it are white, as the document sets them.
const WORD_STYLE = `
html{color-scheme:light;scrollbar-gutter:stable}
body{margin:0;font:400 14px/1.45 "Pretendard Variable","Pretendard","Malgun Gothic","Apple SD Gothic Neo",system-ui,sans-serif}
#word .con-library-docx-wrapper{padding:16px 16px 0;background:none;zoom:var(--docx-zoom,1)}
#word .con-library-docx-wrapper>section.con-library-docx{margin-bottom:16px;box-shadow:none;outline:1px solid var(--line-strong)}
#word.is-reflow .con-library-docx-wrapper{padding:0}
#word.is-reflow section.con-library-docx{align-self:stretch;width:auto!important;min-height:0!important;padding:18px 16px!important;overflow-x:auto}
#word.is-reflow table,#word.is-reflow td{width:auto!important}
#word.is-reflow img{max-width:100%;height:auto}
#word a[href]{color:var(--accent-ink);text-decoration:underline;text-underline-offset:2px}
#word mark.${MARK}{mix-blend-mode:multiply}
#word .con-library-part{margin:8pt 0}
#word .con-library-part table{border-collapse:collapse}
#word .con-library-part :is(td,th){padding:3pt 6pt;border:1px solid var(--line-strong)}
#word .con-library-part[data-said]::before{content:attr(data-said);color:var(--muted)}
`;

/** The console's own letters for an article set here: a frame does not take over the fonts of the page around it. */
function frameFonts(): string {
  return [...document.styleSheets].flatMap((sheet) => {
    try {
      return [...sheet.cssRules].filter((rule) => rule instanceof CSSFontFaceRule)
        .map((rule) => rule.cssText.replace(/url\("([^"]+)"\)/g, (_, at: string) => `url("${new URL(at, sheet.href ?? document.baseURI).href}")`));
    } catch {
      return []; // a style sheet from elsewhere cannot be read
    }
  }).join("");
}

/** Takes out of a page what runs or draws another page in it. The frame would not run it either; this leaves nothing to try. */
function clean(doc: Document) {
  doc.querySelectorAll("script, noscript, iframe, frame, frameset, object, embed, applet, base, meta[http-equiv], link:not([rel~='stylesheet' i])").forEach((n) => n.remove());
  for (const el of doc.querySelectorAll("*")) {
    for (const attr of [...el.attributes]) {
      if (/^(on|srcdoc$)/i.test(attr.name) || (/^(href|src|action|formaction|xlink:href)$/i.test(attr.name) && runsScript(attr.value))) el.removeAttribute(attr.name);
    }
  }
}

/** Every link of an original leads within it or to a tab of its own, never away from the console; the rest are plain words. */
function settleLinks(root: ParentNode, base: string | null) {
  for (const link of root.querySelectorAll("a, area")) {
    const way = linkWay(link.getAttribute("href") ?? link.getAttribute("xlink:href"), base);
    for (const name of ["href", "xlink:href", "target", "ping", "download"]) link.removeAttribute(name);
    if (!way) continue;
    // A place in the document is named by the frame's own address: "#part" alone would be looked for at the console's, or at the publisher's.
    link.setAttribute("href", "inside" in way ? `about:srcdoc${way.inside}` : way.outside);
    link.setAttribute("target", "inside" in way ? "_self" : "_blank");
    if ("outside" in way) link.setAttribute("rel", "noreferrer");
  }
}

const POLICY = {
  // A published page's pictures and styles come from where it was published.
  page: "default-src 'none'; img-src https: http: data:; style-src https: http: 'unsafe-inline'; font-src https: http: data:; media-src https: http:",
  // A Word document carries all it shows with it: it asks nobody for anything.
  word: "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src 'self' data: blob:",
};

/** A document made ready for its frame: cleaned, its links settled, and dressed as a page as published, an article set here, or the desk a Word document is laid on. */
function prepareHtml(html: string, source: string | null, dress: "page" | "article" | "word"): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const base = source && /^https?:/i.test(source) ? source : null;
  clean(doc);
  settleLinks(doc, base);
  const head = doc.head;
  const policy = doc.createElement("meta");
  policy.setAttribute("http-equiv", "Content-Security-Policy");
  policy.setAttribute("content", POLICY[dress === "word" ? "word" : "page"]);
  head.prepend(policy);
  if (base) {
    const b = doc.createElement("base");
    b.href = base;
    b.target = "_blank";
    policy.after(b);
  }
  const style = doc.createElement("style");
  style.textContent = `:root{${frameTones(dress === "article").map(([name, value]) => `${name}:${value}`).join(";")}}` + FRAME_STYLE + (dress === "page" ? "" : frameFonts() + (dress === "article" ? ARTICLE_STYLE : WORD_STYLE));
  head.append(style);
  return `<!doctype html>${doc.documentElement.outerHTML}`;
}

/** No scripts, no forms, no top navigation; links open in a new tab. */
const SANDBOX = "allow-same-origin allow-popups allow-popups-to-escape-sandbox";

/** Escape pressed while reading in the frame reaches the reader around it, which closes on it. */
function passEscape(frame: HTMLIFrameElement | null) {
  frame?.contentDocument?.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !frame.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))) e.preventDefault();
  });
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** What marks a word within a line in a JATS article, and its tag here. A raised or lowered number stays so: 10⁵ is not 105. */
const IN_LINE: Record<string, string> = { sup: "sup", sub: "sub", italic: "i", bold: "b" };

/** A JATS article (as journals deposit them) set as a readable article: title, authors, abstract, sections, tables, figure captions, references. */
function jatsToHtml(xml: string): string {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror")) return `<!doctype html><html><head></head><body class="con-article"><pre>${escapeHtml(xml)}</pre></body></html>`;
  const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
  const one = (selector: string, within: ParentNode = doc) => within.querySelector(selector);
  const line = (el: Element | null | undefined): string => [...(el?.childNodes ?? [])].map((node) => {
    if (!(node instanceof Element)) return node instanceof Text ? escapeHtml(node.data) : "";
    const tag = IN_LINE[node.localName];
    return tag ? `<${tag}>${line(node)}</${tag}>` : line(node);
  }).join("");
  const cell = (el: Element) => {
    const tag = el.localName === "th" ? "th" : "td";
    const spans = ["colspan", "rowspan"].map((name) => (Number(el.getAttribute(name)) > 1 ? ` ${name}="${Number(el.getAttribute(name))}"` : "")).join("");
    return `<${tag}${spans}>${line(el)}</${tag}>`;
  };
  const block = (el: Element): string => {
    switch (el.localName) {
      case "sec": case "boxed-text": case "app": return `<section>${[...el.children].map(block).join("")}</section>`;
      case "title": return `<h2>${line(el)}</h2>`;
      case "p": return `<p>${line(el)}</p>`;
      case "list": return `<ul>${[...el.children].filter((c) => c.localName === "list-item").map((li) => `<li>${line(li)}</li>`).join("")}</ul>`;
      case "fig": case "table-wrap": return `<figure><figcaption><b>${line(one("label", el))}</b> ${line(one("caption", el))}</figcaption>${[...el.querySelectorAll("table")].map(block).join("")}</figure>`;
      case "table": return `<div class="rows"><table>${[...el.querySelectorAll("tr")].map((row) => `<tr>${[...row.children].map(cell).join("")}</tr>`).join("")}</table></div>`;
      case "disp-quote": return `<blockquote>${line(el)}</blockquote>`;
      case "label": case "caption": case "graphic": case "xref": return "";
      default: return el.children.length ? [...el.children].map(block).join("") : (text(el) ? `<p>${line(el)}</p>` : "");
    }
  };
  const meta = one("article-meta");
  const heading = one("title-group article-title", meta ?? doc) ?? one("article-title");
  const journal = text(one("journal-title"));
  const year = text(one("pub-date year", meta ?? doc));
  const authors = [...(meta ?? doc).querySelectorAll("contrib[contrib-type='author'] name")].map((n) => [text(one("given-names", n)), text(one("surname", n))].filter(Boolean).join(" ")).join(", ");
  const abstract = one("abstract", meta ?? doc);
  const body = one("body");
  // The list numbers the references itself.
  const refs = [...doc.querySelectorAll("ref-list ref")].map((r) => `<li>${[...r.children].filter((c) => c.localName !== "label").map(line).join(" ")}</li>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(text(heading))}</title></head><body class="con-article">`
    + `<header><p class="journal">${escapeHtml([journal, year].filter(Boolean).join(", "))}</p><h1>${line(heading)}</h1><p class="authors">${escapeHtml(authors)}</p></header>`
    + (abstract ? `<section class="abstract">${abstract.firstElementChild?.localName === "title" ? "" : "<h2>Abstract</h2>"}${[...abstract.children].map(block).join("") || `<p>${line(abstract)}</p>`}</section>` : "")
    + (body ? [...body.children].map(block).join("") : "")
    + (refs ? `<section><h2>References</h2><ol>${refs}</ol></section>` : "")
    + "</body></html>";
}

/** A Markdown document (a farm's own procedure) set as an article: its title and issuer from the front matter, then its text. */
function markdownToHtml(source: string): string {
  const { meta, blocks } = markdownDocument(source);
  const title = meta.display_title || meta.title || "";
  const byline = [meta.issuer, meta.document_type, meta.version].filter(Boolean).join(", ");
  const body = blocks.map((b) => {
    switch (b.kind) {
      case "heading": return `<h${Math.min(3, b.level + 1)}>${escapeHtml(b.text)}</h${Math.min(3, b.level + 1)}>`;
      case "list": return `<${b.ordered ? "ol" : "ul"}>${b.items.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</${b.ordered ? "ol" : "ul"}>`;
      case "quote": return `<blockquote>${escapeHtml(b.text)}</blockquote>`;
      case "code": return `<pre>${escapeHtml(b.text)}</pre>`;
      default: return `<p>${escapeHtml(b.text)}</p>`;
    }
  }).join("");
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head><body class="con-article">`
    + (title || byline ? `<header>${byline ? `<p class="journal">${escapeHtml(byline)}</p>` : ""}${title ? `<h1>${escapeHtml(title)}</h1>` : ""}</header>` : "")
    + body
    + "</body></html>";
}

function HtmlFrame({ html, article = false, ...props }: ViewerProps & { html: string; article?: boolean }) {
  const { sourceUrl, zoom = 1 } = props;
  const frame = useRef<HTMLIFrameElement>(null);
  const [loads, setLoads] = useState(0);
  const srcDoc = useMemo(() => prepareHtml(html, sourceUrl, article ? "article" : "page"), [html, sourceUrl, article]);
  useMarks(() => frame.current?.contentDocument?.body ?? null, loads, props);
  useEffect(() => {
    const page = frame.current?.contentDocument;
    if (!loads || !page) return;
    const place = placeIn(page.body);
    page.documentElement.style.setProperty("zoom", String(zoom));
    page.documentElement.classList.toggle("is-looked", !!frame.current?.closest("[data-looked]"));
    putBack(place);
  }, [loads, zoom]);
  // An article follows the screen when it turns dark or light.
  useEffect(() => {
    const desk = document.querySelector(".farmer-workspace");
    if (!article || !desk) return;
    const observer = new MutationObserver(() => {
      const root = frame.current?.contentDocument?.documentElement;
      for (const [name, value] of frameTones(true)) root?.style.setProperty(name, value);
    });
    observer.observe(desk, { attributes: true, attributeFilter: ["data-theme", "class"] });
    return () => observer.disconnect();
  }, [article]);
  return (
    <iframe
      ref={frame}
      className={`con-library-frame ${article ? "is-article" : ""}`}
      title={L("원본 문서", "Original document")}
      sandbox={SANDBOX}
      srcDoc={srcDoc}
      onLoad={() => { passEscape(frame.current); setLoads((n) => n + 1); }}
    />
  );
}

// ------------------------------------------------------------------ a Word document

const WORD_OPTIONS = { className: "con-library-docx", inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: true, experimental: false };

/** A web page's text set into a Word document, as part of the document: its words and tables, without what it would run, load or restyle. */
function wordPart(text: string): HTMLElement {
  const part = document.createElement("div");
  part.className = "con-library-part";
  if (!isWebPart(text)) {
    part.dataset.said = L("여기에 끼워 넣은 문서 조각은 이 화면에서 펼치지 못했습니다.", "A piece of another document set in here could not be opened in this view.");
    return part;
  }
  const doc = new DOMParser().parseFromString(text, "text/html");
  clean(doc);
  doc.querySelectorAll("style, link, form, img:not([src^='data:' i])").forEach((n) => n.remove());
  part.append(...doc.body.childNodes);
  return part;
}

/** A Word document drawn, apart from any page: nothing in it is loaded or run before it is laid in its frame. */
async function wordPages(bytes: ArrayBuffer): Promise<Node[]> {
  const { parseAsync, renderDocument } = await import("docx-preview");
  const held = document.createElement("div");
  held.append(...await renderDocument(await parseAsync(bytes.slice(0), WORD_OPTIONS), WORD_OPTIONS));
  held.querySelectorAll("iframe").forEach((frame) => frame.replaceWith(wordPart(frame.srcdoc)));
  settleLinks(held, null);
  return [...held.childNodes];
}

/**
 * A Word document on a desk of its own, in a frame as a web page is: it brings
 * style rules and links along with its text, and what it brings stays there.
 */
function DocxView({ bytes, ...props }: ViewerProps & { bytes: ArrayBuffer }) {
  const { zoom = 1, onFail } = props;
  const frame = useRef<HTMLIFrameElement>(null);
  const desk = useRef<HTMLElement | null>(null);
  const [loads, setLoads] = useState(0);
  const [drawn, setDrawn] = useState(0);
  // A page a little wider than the column is drawn smaller to fit; in a narrow column (a phone) its text flows to the column instead.
  const [fit, setFit] = useState<{ scale: number; reflow: boolean }>({ scale: 1, reflow: false });
  const srcDoc = useMemo(() => prepareHtml('<div id="word"></div>', null, "word"), []);
  useEffect(() => {
    const el = frame.current?.contentDocument?.getElementById("word");
    if (!loads || !el) return;
    let live = true;
    desk.current = el;
    wordPages(bytes).then((pages) => { if (live) { el.replaceChildren(...pages); setDrawn((n) => n + 1); } }).catch(() => { if (live) onFail(""); });
    return () => { live = false; };
  }, [bytes, loads]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = desk.current;
    if (!drawn || !el || !frame.current) return;
    const measure = () => {
      // The page's own width, as the document sets it (in points), and the desk around it.
      const width = el.querySelector<HTMLElement>("section.con-library-docx")?.style.width ?? "";
      const value = parseFloat(width), room = el.ownerDocument.documentElement.clientWidth;
      const natural = value > 0 ? (width.endsWith("pt") ? (value * 96) / 72 : value) + 32 : 0;
      if (!room) return; // behind another tab
      const scale = natural ? Math.min(1, room / natural) : 1;
      setFit(scale >= 0.8 ? { scale, reflow: false } : { scale: 1, reflow: true });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, [drawn]);
  useLayoutEffect(() => {
    const el = desk.current;
    if (!drawn || !el) return;
    el.style.setProperty("--docx-zoom", String(fit.scale * zoom));
    el.classList.toggle("is-reflow", fit.reflow);
    el.ownerDocument.documentElement.classList.toggle("is-looked", !!frame.current?.closest("[data-looked]"));
  }, [drawn, fit, zoom]);
  useHeldPlace(desk, `${fit.scale * zoom} ${fit.reflow}`, drawn);
  useMarks(() => desk.current, drawn, props);
  return (
    <>
      {!drawn && <p className="con-empty" role="status">{L("Word 문서를 펼치는 중", "Opening the Word document")}</p>}
      <iframe ref={frame} className="con-library-frame is-word" title={L("원본 문서", "Original document")} hidden={!drawn} sandbox={SANDBOX} srcDoc={srcDoc} onLoad={() => { passEscape(frame.current); setLoads((n) => n + 1); }} />
    </>
  );
}

// ------------------------------------------------------------------ text and pictures

function TextView({ text, highlights, zoom = 1, query = "", hit = 0, onFound, onMarked }: ViewerProps & { text: string }) {
  const found = useMemo(() => findSpans(text, query.trim() ? query : ""), [text, query]);
  useEffect(() => {
    const quote = findSpan(text, highlights.find((h) => h.kind === "quote")?.text);
    const at = quote ? found.findIndex((f) => f.start >= quote.start && f.start < quote.end) : -1;
    onFound?.(found.length, at < 0 ? null : at);
  }, [found]); // eslint-disable-line react-hooks/exhaustive-deps
  const marks: Mark[] = [];
  const located: boolean[] = [];
  for (const h of highlights) {
    const span = findSpan(text, h.text);
    located.push(!!span);
    if (span) marks.push({ ...span, kind: h.kind === "quote" ? "quote" : "read" });
  }
  const locatedKey = located.join(",");
  useEffect(() => { onMarked?.(located); }, [locatedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  found.forEach((f, i) => marks.push({ ...f, kind: i === hit ? "findnow" : "find" }));
  const box = useRef<HTMLPreElement>(null);
  useHeldPlace(box, zoom);
  useEffect(() => {
    bring(box.current?.querySelector(query.trim() ? `mark.${MARK}.is-findnow` : `mark.${MARK}.is-quote, mark.${MARK}.is-read`), "center");
  }, [hit, query, highlights.length]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <pre className="con-library-plain" ref={box} style={{ ["--zoom" as string]: String(zoom) }}>
      {segments(text, marks).map((s, i) => (s.kind ? <mark key={i} className={`${MARK} is-${s.kind}`}>{s.text}</mark> : <span key={i}>{s.text}</span>))}
    </pre>
  );
}

/**
 * A picture holds no words to mark: its extracted text is a description of it.
 * A drawing (SVG) can hold scripts: they never run in a picture, and by this
 * address not in the console's name either when it is opened in a tab of its own.
 */
function ImageView({ bytes, type, zoom }: { bytes: ArrayBuffer; type: string; zoom: number }) {
  const [url, setUrl] = useState<string | null>(null);
  // As wide as it was taken, or as the column when that is narrower; its size is told from there.
  const [natural, setNatural] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useHeldPlace(box, zoom);
  useEffect(() => {
    if (/svg/i.test(type)) { setUrl(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(decodeText(bytes))}`); return; }
    const made = URL.createObjectURL(new Blob([bytes], { type }));
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [bytes, type]);
  return url ? (
    <div className="con-library-image" ref={box}>
      <img src={url} alt={L("원본 이미지", "Original image")} onLoad={(e) => setNatural(e.currentTarget.naturalWidth)} style={natural ? { width: `calc(min(${natural}px, 100%) * ${zoom})` } : undefined} />
    </div>
  ) : null;
}
