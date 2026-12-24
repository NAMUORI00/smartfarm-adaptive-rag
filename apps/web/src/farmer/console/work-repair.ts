import { replyKind } from "./work-reply.ts";

/** How a repair record stands after a press. Its number is let go only when the farm has said yes or no to it. */
export type RepairEnd = { kind: "recorded" } | { kind: "refused"; error: unknown } | { kind: "unknown"; /** Asked about once more, and still not told. */ asked: boolean };

/** `asked`: an earlier sending had no answer, so the farm is asked about its number before it is sent again. */
export async function recordRepair(asked: boolean, look: () => Promise<{ request_status?: string } | null>, send: () => Promise<unknown>): Promise<RepairEnd> {
  if (asked) {
    // Only an answer about this number says anything of it: a question that was turned down or lost leaves the record as unknown as it was.
    const found = (await look().catch(() => null))?.request_status;
    if (found === "confirmed") return { kind: "recorded" };
    if (found !== "unknown") return { kind: "unknown", asked };
  }
  try {
    await send();
    return { kind: "recorded" };
  } catch (error) {
    return replyKind(error) === "unknown" ? { kind: "unknown", asked } : { kind: "refused", error };
  }
}
