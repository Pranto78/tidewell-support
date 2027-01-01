import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { coverage, freeSlots, type BookingResult } from "./booking";
import { buttons } from "./choices";
import { dayLabel, formSchema, matchArea, type Details } from "./visit-rules";

type Time = Pick<Details, "day" | "window">;
export type NewTime = Time & { token: string };

// Kept only in this chat's server state after ID and phone verification.
export type ManagedVisit = {
  id: string;
  revision: number;
  expires: number;
  cancel?: "ask" | "reference";
  edit?: string;
  review?: Time & { confirm: string };
};
type Result = BookingResult & { managed?: ManagedVisit };
const verify = {
  reply:
    "To change a visit, use the browser you booked with and enter your order ID and the last four phone digits. If you booked elsewhere, the office can help." +
    buttons(["Order status", "Ask the office"]),
};
const fee = "Changes are free at least 24 hours ahead. Later changes cost $35.";
const keep = "Your current visit is unchanged.";
const timeLabel = (slot: Time) => dayLabel(slot.day) + ", " + slot.window;

/** Recognize a request to start cancellation, never confirmation or permission to cancel. */
export function asksToCancel(text: string) {
  if (
    /\b(?:don['’]?t|do not|not to|never|instead of|avoid|fees?|charges?|costs?|policy|penalt\w*|how much|how (?:late|long|soon)|deadline|what if|what happens|refund\w*|reschedule|without)\b/i.test(
      text,
    )
  )
    return false;
  return (
    /\b(?:cancel(?:l?ing|l?ation)?|call off)\b/i.test(text) &&
    /\b(?:booking|visit|appointment|order|repair|technician|TW[ -]?\d{4})\b/i.test(text)
  );
}

export async function changeVisit(
  client: PoolClient,
  chat: string,
  managed: ManagedVisit | undefined,
  input: { message?: string; reschedule?: NewTime; confirmation?: string; reviewCancellation?: boolean },
): Promise<Result | undefined> {
  const text = input.message?.trim() ?? "";
  const change =
    /^(?:(?:can i|please|i want to|i need to) )?(?:reschedule|change|move) (?:my |the |this )?(?:visit|appointment|order|booking)[?.! ]*$/i.test(
      text,
    );
  const yes =
    managed?.cancel === "ask" &&
    /^(?:yes(?:,? cancel(?: (?:my )?visit)?)?|confirm cancellation)[.! ]*$/i.test(text);
  const reference = managed?.cancel === "reference" && /^TW[ -]?(\d{4})$/i.exec(text);
  if (managed && /^(?:keep my visit|discard changes|no|never ?mind|cancel)[.! ]*$/i.test(text))
    return { reply: keep };
  const confirmation = managed?.review && (input.confirmation || /^confirm (?:new time|change)$/i.test(text));
  if (!change && !input.reviewCancellation && !yes && !reference && !confirmation && !input.reschedule)
    return;
  if (!managed || managed.expires <= Date.now()) return verify;

  // Lock the original row and recheck browser ownership and version before every action.
  const {
    rows: [visit],
  } = await client.query(
    `SELECT v.customer, v.visit_day::text AS day, v.window_label AS window
     FROM visits v JOIN conversations owner ON owner.id=v.chat
     JOIN conversations current_chat ON current_chat.id=$1 AND current_chat.guest_hash=owner.guest_hash
     WHERE v.id=$2 AND v.reschedules=$3 AND v.cancelled_at IS NULL
     FOR UPDATE OF v`,
    [chat, managed.id, managed.revision],
  );
  if (!visit)
    return {
      reply:
        "That visit has changed or is no longer available. Please check its status again." +
        buttons(["Order status"]),
    };
  const { address, area: neighbourhood } = visit.customer;
  const suffix = ", " + neighbourhood;
  const parsed = formSchema.safeParse({
    ...visit.customer,
    address: address?.endsWith(suffix) ? address.slice(0, -suffix.length) : address,
  });
  if (!parsed.success) return { reply: "The office can help update this visit.", reason: "Service change" };
  const original = { ...parsed.data, day: visit.day, window: visit.window };
  const base = { id: managed.id, revision: managed.revision, expires: managed.expires };
  if (input.reviewCancellation)
    return {
      reply:
        "Cancel your " +
        original.appliance +
        " visit on " +
        timeLabel(original) +
        "? " +
        fee +
        "\nYou can also move it without cancelling." +
        buttons(["Yes, cancel visit", "Change my visit", "Keep my visit"]),
      managed: { ...base, cancel: "ask" },
    };
  if (yes)
    return {
      reply:
        "To finish cancelling, type the order ID from your confirmation. Your visit stays booked until the ID matches." +
        buttons(["Keep my visit"]),
      managed: { ...base, cancel: "reference" },
    };
  if (reference) {
    if ("TW-" + reference[1] !== visit.customer.reference)
      return {
        reply:
          "That ID doesn’t match the visit you verified. Nothing was cancelled. Please enter the matching order ID." +
          buttons(["Keep my visit"]),
        managed,
      };
    await client.query("UPDATE visits SET cancelled_at=now() WHERE id=$1", [managed.id]);
    const active = await client.query("SELECT 1 FROM visits WHERE chat=$1 AND cancelled_at IS NULL LIMIT 1", [
      chat,
    ]);
    return {
      booked: !!active.rowCount,
      reply:
        "Your visit has been cancelled. Would you like to book another repair?" +
        buttons(["Book a repair", "That’s all"]),
    };
  }
  if (managed.revision >= 2)
    return {
      reply: "This visit has already been moved twice. The office can help with another change.",
      reason: "Reschedule limit",
    };
  const edit = (reply: string): Result => {
    const token = randomUUID();
    return { reply, managed: { ...base, edit: token }, draft: { ...original, reschedule: token } };
  };
  if (change)
    return edit(
      "Choose a new date and time below. Your current visit stays booked until you confirm the change. " +
        fee,
    );

  if (input.reschedule && input.reschedule.token !== managed.edit) return verify;
  if (confirmation && input.confirmation && input.confirmation !== managed.review?.confirm) return verify;
  const proposed = input.reschedule ?? managed.review;
  if (!proposed) return verify;
  const { day, window } = proposed;
  if (day === original.day && window === original.window)
    return edit("That’s your current time. Choose a different date or visit window.");
  const area = matchArea(original.area, await coverage(client));
  if (!area) return { reply: "The office can help update this visit.", reason: "Service change" };

  // Serialize final allocation with new bookings. Until UPDATE succeeds the old slot is still held.
  if (confirmation) await client.query("SELECT pg_advisory_xact_lock(hashtext('tidewell-order-id'))");
  const slot = (await freeSlots(client, area.zone, original.appliance)).find(
    (s) => s.day === day && s.window === window,
  );
  if (!slot) return edit("That time is unavailable. " + keep + " Please pick another time.");
  if (!confirmation) {
    const confirm = randomUUID();
    return {
      reply:
        "Please review your new time.\nCurrent · " +
        timeLabel(original) +
        "\nNew time · " +
        timeLabel(proposed) +
        "\n" +
        fee,
      managed: { ...managed, review: { day, window, confirm } },
      draft: { ...original, day, window, reschedule: managed.edit, confirm },
    };
  }
  await client.query(
    `UPDATE visits SET visit_day=$2, window_label=$3, technician=$4, place=$5,
       customer=customer || $6::jsonb, reschedules=reschedules+1 WHERE id=$1`,
    [managed.id, day, window, slot.tech, slot.place, JSON.stringify({ day, window })],
  );
  return {
    reply:
      "Your visit has been rescheduled for " +
      timeLabel(proposed) +
      ". Your order ID stays the same." +
      buttons(["Order status"]),
  };
}
