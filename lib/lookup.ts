import type { PoolClient } from "pg";
import { buttons } from "./choices";
import { dayLabel } from "./visit-rules";

export const orderPattern = /\bTW[\s-]?(\d{4})\b/i;
export const emailPattern = /[\w.+-]+@[\w.-]+\.[a-z]{2,}/i;
export const trackPattern =
  /\btrac?k(?:ing)?\b|\b(?:order|job|booking|visit) (?:id|number|status|update)|status of (?:my|the|an) (?:order|booking|visit|repair)|where(?:’s| is|'s|s)? (?:is )?my (?:order|repair|booking)|\b(?:check|find|see|view|show)(?: me)? (?:my |an? |the |another )?(?:orders?|bookings?)\b|\b(?:help with|about) my (?:order|booking)|\b(?:have|got) an? (?:existing )?order\b|^(?:my )?(?:orders?|bookings)[?. ]*$/i;
const ownVisit =
  /\b(?:when|what (?:time|day|date)|where)\b.*\bmy (?:visit|appointment|booking|technician)\b/i;
const lostId =
  /\b(?:can['’]?t|can ?not|don['’]?t|do not|didn['’]?t) (?:find|have|remember|know|get|see)\b.*\b(?:order|booking|id)\b|\b(?:lost|forgot\w*|missing)\b.*\b(?:order|booking) (?:id|number)\b/i;

export const asksTracking = (text: string) =>
  trackPattern.test(text) || ownVisit.test(text) || lostId.test(text);

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

type Order = {
  visit?: string;
  revision: number;
  id?: string;
  appliance?: string;
  status: string;
  day?: string;
  window_label?: string;
};

function orderCard({ id, visit, appliance, status, day, window_label }: Order) {
  const scheduled = status === "scheduled" && day;
  return (
    [
      "Here’s your order.",
      ...(id ? ["Order ID · " + id] : []),
      ...(appliance ? ["Appliance · " + capital(appliance)] : []),
      "Status · " + capital(status),
      ...(scheduled ? ["When · " + dayLabel(day) + ", " + window_label] : []),
      ...(status === "awaiting parts" ? ["We can arrange a visit once the part arrives."] : []),
    ].join("\n") +
    buttons([
      ...(scheduled && visit ? ["Change my visit", "Cancel my visit"] : []),
      "Track another order",
      "Ask the office",
    ])
  );
}

// Only the immediate verified response can show a tracking card. History is browser-scoped, never proof.
export const hiddenOrder =
  "Order details hidden. Enter the order ID and last four phone digits to check again.";
export function privateInput(body: string) {
  return orderPattern.test(body) ||
    /^\s*[,.:/-]?\s*\d{4}\b|(?:last (?:4|four)(?: digits)?|phone|ending in)\s*(?:are|is|:)?\s*\d{4}\b/i.test(
      body,
    )
    ? "Order details submitted"
    : body;
}

const askForProof =
  "What are the last four digits of the phone number on that order? If there’s no phone number, ask the office for help." +
  buttons(["Ask the office"]);
const askForOrder =
  "To protect your privacy, I need your order ID (TW- followed by four digits) and the last four digits of the phone number on the order." +
  buttons(["I can’t find my order ID", "Ask the office"]);
const askToCancel =
  "I can help you cancel a repair visit. In the browser you booked with, send your order ID (TW- followed by four digits) and the last four digits of your phone number.\n" +
  "You’ll see the visit and cancellation terms first. To finish, choose “Yes, cancel visit” and re-enter the order ID. Nothing has been cancelled yet." +
  buttons(["I can’t find my order ID", "Ask the office"]);

export async function lookup(
  client: PoolClient,
  message: string,
  pending?: string,
  failures = 0,
  chat?: string,
  cancelling = false,
) {
  if (failures >= 3)
    return {
      reply:
        "Please contact the office for verification help at (555) 010-0100." + buttons(["Ask the office"]),
      failures,
    };
  if (/\b(?:mr|mrs|ms|dr)\.?\s+\w+|someone else['’]?s|another person['’]?s|\bby name\b/i.test(message))
    return {
      reply:
        "I can’t look up orders by name. To check your own order, enter its ID and the last four digits of the phone number on it." +
        buttons(["Ask the office"]),
      failures,
    };
  const match = message.match(orderPattern);
  if (!match && lostId.test(message))
    return {
      reply:
        "Your order ID starts with TW- and is in your booking confirmation.\nStill can’t find it? The office can look it up for you." +
        buttons(["Track an order", "Ask the office"]),
      failures,
    };
  const id = match ? "TW-" + match[1] : pending;
  if (!id || id === "waiting" || (!match && asksTracking(message)))
    return { reply: cancelling ? askToCancel : askForOrder, order: "waiting", failures };
  // Never treat a second order ID, email address, or an incidental year as phone proof.
  const proof = match ? message.slice(match.index! + match[0].length).trim() : message.trim();
  const digits = proof.match(
    /^(?:[,.:/-]\s*)?(\d{4})(?:$|\s+(?:when|was|please|what|where|can)\b)|(?:last (?:4|four)(?: digits)?|phone|ending in)\s*(?:are|is|:)?\s*(\d{4})\b/i,
  );
  if (!digits || orderPattern.test(proof) || emailPattern.test(message))
    return { reply: askForProof, order: id, failures };
  const suffix = digits[1] || digits[2];
  // Limit attempts per reference across browsers and new conversations.
  const bucket = "verify:" + id;
  const limit = await client.query(
    `INSERT INTO request_limits(bucket) VALUES ($1)
     ON CONFLICT(bucket) DO UPDATE SET
       hits=CASE WHEN request_limits.since<=now()-interval '15 minutes' THEN 1 ELSE request_limits.hits+1 END,
       since=CASE WHEN request_limits.since<=now()-interval '15 minutes' THEN now() ELSE request_limits.since END
     WHERE request_limits.hits<6 OR request_limits.since<=now()-interval '15 minutes'`,
    [bucket],
  );
  if (!limit.rowCount)
    return {
      reply:
        "Please wait 15 minutes before trying again, or ask the office for help." +
        buttons(["Ask the office"]),
      failures,
    };
  const {
    rows: [order],
  } = await client.query<Order>(
    `SELECT NULL AS appliance, status, visit_day::text AS day, window_label, NULL::uuid AS visit, 0 AS revision FROM orders
     WHERE id=$1 AND last_four=$2
     UNION ALL
     SELECT customer->>'appliance', CASE WHEN v.cancelled_at IS NULL THEN 'scheduled' ELSE 'cancelled' END,
       visit_day::text, window_label, CASE WHEN c.guest_hash=(SELECT guest_hash FROM conversations WHERE id=$3)
       AND v.cancelled_at IS NULL THEN v.id END, v.reschedules
     FROM visits v JOIN conversations c ON c.id=v.chat
     WHERE customer->>'reference'=$1 AND right(regexp_replace(customer->>'phone','\\D','','g'),4)=$2`,
    [id, suffix, chat],
  );
  if (!order) {
    const last = failures >= 2;
    return {
      reply:
        "I couldn’t verify those details. Check the order ID and the last four digits of the phone number." +
        (last ? "" : buttons(["I can’t find my order ID", "Ask the office"])),
      order: id,
      failures: failures + 1,
      reason: last ? "Verification help" : undefined,
    };
  }
  await client.query("DELETE FROM request_limits WHERE bucket=$1", [bucket]);
  if (cancelling && !order.visit)
    return {
      reply:
        (order.status === "cancelled"
          ? "This visit is already cancelled."
          : "I can’t cancel this order here. Use the browser you booked with or ask the office for help.") +
        buttons(["Ask the office"]),
      source: "Verified order",
      failures: 0,
    };
  return {
    reply: orderCard({ ...order, id }),
    source: "Verified order",
    failures: 0,
    managed: order.visit
      ? { id: order.visit, revision: order.revision, expires: Date.now() + 300_000 }
      : undefined,
  };
}
