import type { FarmId, KnowledgeDocument } from "../../types";
import { firstDocument, libraryBooks, libraryEntries } from "../library-entries.ts";
import { readableLocator } from "../readable-excerpt.ts";
import { addressTail, kindWord, plainTitle, plainWords, sortGuides } from "./library-model.ts";

/** A guide that can be named for a question, by the name and in the order the library gives it. */
export type PickGuide = {
  id: string;
  name: string;
  /** What kind it is, who published it and which pages; its address too, where two guides would read the same. */
  about: string;
  documentIds: string[];
  /** The page it opens on. */
  first: string;
};

/** The library's counts are not at hand here: the order goes by the kind of guide. */
const UNCOUNTED = { chars: 0, cultivationTerms: 0, cited: 0, lastCitedAt: null, emptyParts: 0 };

/**
 * The guides answers may use, one row each however many pages they are kept in:
 * official guides and the farm's own procedures first, then references and papers.
 */
export function guidesToPick(documents: readonly KnowledgeDocument[], farmId: FarmId): PickGuide[] {
  const inUse = documents.filter((d) => d.status === "ready" && d.retrievalState === "active");
  const guides = sortGuides(libraryBooks(libraryEntries(inUse, farmId)), "suggested", false, () => UNCOUNTED);
  const rows = guides.map((g) => ({
    id: g.id, name: plainTitle(g.title), documentIds: g.documentIds, first: firstDocument(g, inUse),
    about: [kindWord(g.evidenceClass), g.issuer && plainWords(g.issuer), g.year, g.pages && readableLocator(g.pages)].filter(Boolean).join(", "),
  }));
  const said = rows.map((r) => `${r.name}|${r.about}`);
  const seen = new Map<string, number>();
  for (const s of said) seen.set(s, (seen.get(s) ?? 0) + 1);
  return rows.map((r, i) => {
    const address = seen.get(said[i])! > 1 && addressTail(guides[i].url);
    return address ? { ...r, about: `${r.about}, ${address}` } : r;
  });
}

/** The guides with a part among the chosen documents. */
export const guidesOf = (guides: readonly PickGuide[], documentIds: readonly string[]): PickGuide[] =>
  guides.filter((g) => g.documentIds.some((id) => documentIds.includes(id)));
