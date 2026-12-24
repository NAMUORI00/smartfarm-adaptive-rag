import { AiMark } from "../AiBrief";
import { FarmIcon } from "../FarmIcon";
import { getLang, L } from "../i18n";
import { replaying } from "../replaying";
import { useRecordedQuestions } from "./chat-demo";

/** One ready question beside the figures it is about. A replayed farm holds the answers to a few questions only, and says so. */
export function AskAdvisor({ title, text, question, onAsk }: { title: string; text: string; question: string; onAsk: (question: string) => void }) {
  const recorded = useRecordedQuestions();
  const mute = replaying() && !!recorded && !recorded.some((r) => r.question === question && r.lang === getLang());
  return (
    <section className="con-fc-part con-fc-explain">
      <h3><AiMark />{title}</h3>
      <p>{text}</p>
      <button type="button" className="con-btn" data-spot="explain" disabled={mute} onClick={() => onAsk(question)}><FarmIcon name="advisor" />{L("AI에게 묻기", "Ask AI")}</button>
      {mute && <p>{L("공개 데모에는 이 질문의 답이 녹화되어 있지 않습니다. 농장에 연결하면 답합니다.", "The public demo holds no recorded answer to this. Connected to a farm, it answers.")}</p>}
    </section>
  );
}
