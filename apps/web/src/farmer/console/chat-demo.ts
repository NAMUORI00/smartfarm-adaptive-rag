import { useEffect, useState } from "react";
import { askedAt } from "./chat-past.ts";
import { L } from "../i18n.ts";
import { replaying } from "../replaying.ts";

/**
 * The public demo holds the answer to a few questions only, each asked at one
 * place and in one language. There the panel offers those, so nothing it puts
 * forward is refused. On a running farm none of this is read.
 */
export type AskPlace = { zoneId: string | null; bedId: string | null; tier: number | null };
export type RecordedQuestion = AskPlace & { question: string; lang: "ko" | "en" };

type Body = { question?: string; bed_id?: string | null; tier?: number | null; selected_zone_ids?: string[]; zone_scope_mode?: string; answer_language?: string };
/** The questions a recording has an answer for, from the list of what was sent while it was made. */
export function recordedQuestions(manifest: unknown): RecordedQuestion[] {
  const posts = (manifest as { posts?: { path?: string; body?: Body | null }[] } | null)?.posts ?? [];
  return posts.flatMap(({ path, body }) => (path === "/v1/advisor/questions" && body?.question ? [{
    question: body.question,
    lang: body.answer_language === "en" ? "en" as const : "ko" as const,
    bedId: body.bed_id ?? null,
    tier: body.tier ?? null,
    zoneId: body.zone_scope_mode === "focused" ? body.selected_zone_ids?.[0] ?? null : null,
  }] : []));
}

const samePlace = (a: AskPlace, b: AskPlace) => (a.bedId || b.bedId ? a.bedId === b.bedId && a.tier === b.tier : a.zoneId === b.zoneId);

/** What can be asked from a place: the suggestions that have an answer there, or, with none among them, what was asked there instead. */
export function answered<S extends { question: string }>(recorded: readonly RecordedQuestion[], at: AskPlace, lang: string, suggestions: readonly S[], named: (question: string) => S): S[] {
  const here = [...new Set(recorded.filter((r) => r.lang === lang && samePlace(r, at)).map((r) => r.question))];
  const kept = suggestions.filter((s) => here.includes(s.question));
  return kept.length ? kept : here.map(named);
}

/** Said where a place has no recorded answer at all: where the answers are. Null when it has one. */
export function demoNote(recorded: readonly RecordedQuestion[], at: AskPlace, lang: string, zoneLabel: (id: string) => string): string | null {
  const own = recorded.filter((r) => r.lang === lang);
  if (!own.length || own.some((r) => samePlace(r, at))) return null;
  const size = (r: AskPlace) => (r.bedId ? 2 : r.zoneId ? 1 : 0);
  const places = [...new Set([...own].sort((a, b) => size(a) - size(b)).map((r) => askedAt({ queryContext: { bedId: r.bedId, tier: r.tier, zoneScopeMode: r.zoneId ? "focused" : "all", selectedZoneIds: r.zoneId ? [r.zoneId] : [], selectedSourceIds: [], includeSimulationContext: true, sourceVisibility: "public" } }, zoneLabel)))];
  const names = places.map((p) => (p === "Whole farm" ? "the whole farm" : p.replace(", tier", " tier")));
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
  return L(`공개 데모에는 이 자리의 답이 없습니다. ${places.join(", ")}에서 물으면 답을 볼 수 있습니다.`, `The public demo has no answer for this place. It has answers for ${list}.`);
}

/** The demo's recorded questions; null on a running farm, and until they are known. */
export function useRecordedQuestions(): RecordedQuestion[] | null {
  const [recorded, setRecorded] = useState<RecordedQuestion[] | null>(null);
  const on = replaying();
  useEffect(() => {
    if (!on) return;
    let live = true;
    fetch(`${import.meta.env.BASE_URL}demo-data/manifest.json`)
      .then((r) => (r.ok ? r.json() : null))
      .then((manifest: unknown) => { const found = recordedQuestions(manifest); if (live && found.length) setRecorded(found); })
      .catch(() => undefined); // The suggestions stay as they are.
    return () => { live = false; };
  }, [on]);
  return recorded;
}
