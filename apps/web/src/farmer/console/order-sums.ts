import type { CropCycle, FarmLayout } from "../../farm-spatial";
import type { FarmId } from "../../types";
import { kept } from "../storage";
import { booksKey, checkOrders, pressing, readBooks } from "./farm-money";
import { guideMonthsOf } from "./crop-choice";
import { choiceKey, forecastRows, readChoice } from "./crop-forecast";
import { cropRows } from "./crop-rows";
import type { WatchedOrder } from "./order-watch";

/** The same sums as on the business screen, for the orders that press. */
export async function ordersToWatch(farmId: FarmId, layout: FarmLayout, cycles: readonly CropCycle[], now = Date.now()): Promise<WatchedOrder[]> {
  const { orders } = readBooks(kept.get(booksKey(farmId)));
  if (!orders.length) return [];
  const months = await guideMonthsOf(farmId, cycles), rows = forecastRows(cropRows(layout, [...cycles], now), [...cycles], { choice: readChoice(kept.get(choiceKey(farmId))), months, now });
  return checkOrders(orders, rows, now).filter(pressing).map(({ order: { id, part, kg, by }, days, answer }) => ({ id, part, kg, by, days, missing: answer && (answer.verdict === "short" ? answer.missing : 0) }));
}
