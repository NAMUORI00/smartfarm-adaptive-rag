/**
 * Which answer on the sheet is the one a question is waiting for. The sheet
 * shows the newest answer of the place that is open, so it changes when the
 * place does as well: that one was there before, and is not news.
 */
export function answerWait(first: string | null) {
  let seen = first, out: { question: string; over: string | null } | null = null, awaiting = false;
  return {
    /** A question leaves, over the answer that stands now. */
    ask(question: string, newest: string | null) { out = { question, over: newest }; awaiting = true; },
    /** Another place is open: the answer that stands there is what a coming one is measured against. */
    move(newest: string | null) { seen = newest; if (out) out.over = newest; else awaiting = false; },
    /** The sending is over. The question comes back when it brought no answer. */
    end(newest: string | null, failed: boolean): string | null {
      const was = out;
      out = null;
      if (!was || !failed || newest !== was.over) return null;
      awaiting = false;
      return was.question;
    },
    /** The answer on the sheet, looked at again: whether it is another one, and whether it is the one waited for. */
    look(newest: string | null): "same" | "other" | "awaited" {
      if (seen === newest) return "same";
      seen = newest;
      if (!newest || !awaiting) return "other";
      awaiting = false;
      return "awaited";
    },
  };
}
