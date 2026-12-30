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

type Order = { id?: string; appliance?: string; status: string; day?: string; window_label?: string };

function orderCard({ id, appliance, status, day, window_label }: Order) {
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
    buttons([...(scheduled ? ["Change my visit"] : []), "Track another order", "Ask the office"])
  );
}

/** Visits booked from this browser. Its private cookie already proves who is asking. */
export async function ownOrders(client: PoolClient, chat: string, message: string) {
  const id = message.match(orderPattern)?.[1];
  if (!id && /\b(?:another|different|other)\b|\d{4}|@/i.test(message)) return;
  const { rows } = await client.query<Order>(
    `SELECT v.customer->>'reference' AS id, v.customer->>'appliance' AS appliance, 'scheduled' AS status,
      v.visit_day::text AS day, v.window_label
     FROM visits v JOIN conversations c ON c.id=v.chat
     WHERE c.guest_hash=(SELECT guest_hash FROM conversations WHERE id=$1)
       AND ($2::text IS NULL OR v.customer->>'reference'=$2)
     ORDER BY v.visit_day, v.window_label LIMIT 8`,
    [chat, id ? "TW-" + id : null],
  );
  if (!rows.length) return;
  const named = rows.filter((row) => row.id);
  if (rows.length === 1 || !named.length) return { reply: orderCard(rows[0]), source: "Verified order" };
  return {
    reply:
      "Which order would you like to check?" +
      buttons([...named.map((row) => row.id + " · " + capital(row.appliance!)), "Track another order"]),
  };
}

// The same words for every ID, so nobody learns whether an order exists.
const askForProof =
  "Thanks. Now send the last four digits of the phone number on the order.\nNo phone on it? Send the order email instead." +
  buttons(["I can’t find my order ID", "Ask the office"]);
const askForOrder =
  "Let’s find your order. Send me these two together.\nOrder ID · TW- and four digits\nPhone · Last four digits of the number on the order\nFor example: TW-1234 5678" +
  buttons(["I can’t find my order ID", "Ask the office"]);

export async function lookup(client: PoolClient, message: string, pending?: string, failures = 0) {
  if (failures >= 3)
    return {
      reply:
        "Please contact the office for verification help at (555) 010-0100." + buttons(["Ask the office"]),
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
  const proof = message.replace(orderPattern, "");
  const email = proof.match(emailPattern)?.[0].toLowerCase();
  const digits = proof.replace(emailPattern, "").match(/\b\d{4}\b/)?.[0];
  // Asking to track again starts over, so an earlier ID is not reused.
  const again = !match && !email && !digits;
  if (!id || id === "waiting" || again) return { reply: askForOrder, order: "waiting", failures };
  if (!email && !digits) return { reply: askForProof, order: id, failures };
  const {
    rows: [order],
  } = await client.query<Order>(
    `SELECT NULL AS appliance, status, visit_day::text AS day, window_label FROM orders
     WHERE id=$1 AND ((last_four IS NOT NULL AND last_four=$2) OR (last_four IS NULL AND fallback_email=$3))
     UNION ALL
     SELECT customer->>'appliance', 'scheduled', visit_day::text, window_label FROM visits
     WHERE customer->>'reference'=$1 AND right(regexp_replace(customer->>'phone','\\D','','g'),4)=$2`,
    [id, digits ?? null, email ?? null],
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
  return { reply: orderCard({ ...order, id }), source: "Verified order", failures: 0 };
}
