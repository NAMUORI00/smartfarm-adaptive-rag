import { getAdvisorSession, getAdvisorSessions, getKnowledge } from "../../api";
import type { AdvisorTurn, FarmId, KnowledgeDocument } from "../../types";
import { bookTexts, knowledgeDocument } from "../assist-api";
import type { KnowledgeDocumentDetail } from "../assist-api";
import { bookKey } from "../doc-reader";
import { L } from "../i18n";
import { replaying } from "../replaying";
import { excerptsOf } from "./library-model";
import type { Excerpt } from "./library-model";

/**
 * A guide's text, from wherever this farm still has it: every page in one
 * request; else the few pages one by one; else the parts that saved answers
 * were given. Text that is not kept here ("absent") is told apart from text
 * that could not be asked for ("lost"): only the second is worth trying again.
 */
export type GuideText =
  | { state: "ready"; docs: KnowledgeDocumentDetail[] }
  | { state: "absent" | "lost"; docs: KnowledgeDocumentDetail[]; excerpts: Excerpt[] };

/** Why a guide's text is not on screen, in one sentence. */
export const absentWords = () => (replaying()
  ? L("본문은 이 기록에 없습니다.", "Its text is not in this record.")
  : L("본문을 찾지 못했습니다. 지워졌거나 이 농장에서 볼 수 없는 자료입니다.", "Its text was not found. The guide was removed or is not visible on this farm."));

/** A stored page's text: its passages in order, a line between them. */
const pageText = (doc: KnowledgeDocumentDetail) => [...doc.chunks].sort((a, b) => a.ordinal - b.ordinal).map((c) => c.text).join("\n");

const gone = (reason: unknown) => [403, 404, 410].includes((reason as { status?: number } | null)?.status ?? 0);
/** The pages stored, asked for in one request; when none comes back, the first few by name. `gone`: the farm does not keep them. */
async function storedPages(farmId: FarmId, documentIds: string[]): Promise<{ docs: KnowledgeDocumentDetail[]; gone: boolean }> {
  const docs = await bookTexts(farmId, documentIds);
  if (docs.length) return { docs, gone: false };
  const single = await Promise.allSettled(documentIds.slice(0, 3).map((id) => knowledgeDocument(farmId, id)));
  return {
    docs: single.flatMap((s) => (s.status === "fulfilled" ? [s.value] : [])),
    gone: single.every((s) => s.status === "rejected" && gone(s.reason)),
  };
}
/** A guide's text as far as it is at hand, for looking words up. */
export const textAtHand = async (farmId: FarmId, documentIds: string[]) =>
  (await storedPages(farmId, documentIds)).docs.map((d) => ({ id: d.id, text: pageText(d) })).filter((d) => d.text.trim());

const turns = new Map<string, Promise<AdvisorTurn[]>>();
/** The answers saved lately, read once: only when a guide's own text is not at hand. */
function savedTurns(farmId: FarmId): Promise<AdvisorTurn[]> {
  if (!turns.has(farmId)) {
    turns.set(farmId, (async () => {
      const sessions = (await getAdvisorSessions(farmId)).slice(0, 5);
      const read = await Promise.allSettled(sessions.map((s) => getAdvisorSession(farmId, s.id)));
      return read.flatMap((r) => (r.status === "fulfilled" ? r.value.turns : []));
    })().catch(() => { turns.delete(farmId); return []; }));
  }
  return turns.get(farmId)!;
}

// Every page of the library, read once, to step to the neighbouring pages of the same guide.
const libraries = new Map<string, Promise<KnowledgeDocument[]>>();
export function libraryDocuments(farmId: FarmId) {
  // A list that could not be reached comes back empty: it is not kept, and is asked for again the next time.
  if (!libraries.has(farmId)) libraries.set(farmId, getKnowledge(farmId).then((r) => { if (r.state !== "connected") libraries.delete(farmId); return r.data; }));
  return libraries.get(farmId)!;
}
export const forgetLibraryDocuments = () => libraries.clear();
/** The pages stored of the same guide as this one, itself included. */
export const sameGuide = (page: KnowledgeDocument, library: KnowledgeDocument[]) => { const key = bookKey(page); return library.filter((d) => bookKey(d) === key); };

/**
 * A page's text, for the source beside an answer: asked for by its name, else
 * taken from its guide's pages asked for together, as the library reads them.
 * Not kept here ("missing") is told apart from not reached ("lost").
 */
export async function sourceText(farmId: FarmId, documentId: string): Promise<KnowledgeDocumentDetail | "missing" | "lost"> {
  try {
    return await knowledgeDocument(farmId, documentId);
  } catch (e) {
    if (!gone(e)) return "lost";
  }
  const library = await libraryDocuments(farmId);
  const page = library.find((d) => d.id === documentId);
  const guide = page ? await bookTexts(farmId, sameGuide(page, library).map((d) => d.id)) : [];
  return guide.find((d) => d.id === documentId) ?? "missing";
}

export async function guideText(farmId: FarmId, documentIds: string[]): Promise<GuideText> {
  const stored = await storedPages(farmId, documentIds);
  if (stored.docs.length) return { state: "ready", docs: stored.docs };
  return { state: stored.gone ? "absent" : "lost", docs: [], excerpts: excerptsOf(documentIds, await savedTurns(farmId)) };
}
