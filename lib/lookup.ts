import type { PoolClient } from "pg";
import { dayLabel } from "./visit-rules";

export const orderPattern = /\bTW[\s-]?(\d{4})\b/i;
export const emailPattern = /[\w.+-]+@[\w.-]+\.[a-z]{2,}/i;
export const verifyPrompt =
  "Please share the order ID (TW- followed by four digits) and the last four digits of the phone on the order. If there was no phone, use the order email instead. The ID is in your booking confirmation. If you can’t find it, call the office at (555) 010-0100.";
export const trackPattern =
  /\b(?:order|job|booking|visit) (?:id|number|status|update)|status of (?:my|the|an) (?:order|booking|visit|repair)|where(?:’s| is|'s) my (?:order|repair|booking)|track (?:my|an|the) (?:order|booking|visit|repair)|check (?:my |an )?(?:order|booking)/i;
const ownVisit = /\b(?:when|what (?:time|day|date)|where)\b.*\bmy (?:visit|appointment|booking|technician)\b/i;

/** Visits booked in this chat. The chat cookie already proves who is asking. */
export async function bookedHere(client: PoolClient, chat: string, message: string) {
  if (orderPattern.test(message) || emailPattern.test(message) || /\d{4}/.test(message)) return;
  if (!trackPattern.test(message) && !ownVisit.test(message)) return;
  const { rows } = await client.query(
    `SELECT customer->>'reference' AS id, customer->>'appliance' AS appliance, visit_day::text AS day, window_label
     FROM visits WHERE chat=$1 ORDER BY visit_day, window_label`,
    [chat],
  );
  if (!rows.length) return;
  return {
    reply:
      rows
        .map((r) =>
          [
            `Your ${r.appliance} visit is scheduled.`,
            ...(r.id ? ["Order ID · " + r.id] : []),
            "When · " + dayLabel(r.day) + ", " + r.window_label,
          ].join("\n"),
        )
        .join("\n") + "\nFor a different order, share its ID and the last four digits of the phone on it.",
    source: "Verified order",
    order: "waiting",
  };
}

export async function lookup(client: PoolClient, message: string, pending?: string, failures = 0) {
  if (failures >= 3)
    return { reply: "Please contact the office for verification help at (555) 010-0100.", failures };
  const match = message.match(orderPattern);
  const id = match ? "TW-" + match[1] : pending;
  const proof = message.replace(orderPattern, "");
  const email = proof.match(emailPattern)?.[0].toLowerCase();
  const digits = proof.replace(emailPattern, "").match(/\b\d{4}\b/)?.[0];
  if (!id || id === "waiting" || (!email && !digits))
    return { reply: verifyPrompt, order: id || "waiting", failures };
  const {
    rows: [order],
  } = await client.query(
    `SELECT status, visit_day::text AS day, window_label FROM orders
     WHERE id=$1 AND ((last_four IS NOT NULL AND last_four=$2) OR (last_four IS NULL AND fallback_email=$3))
     UNION ALL
     SELECT 'scheduled', visit_day::text, window_label FROM visits
     WHERE customer->>'reference'=$1 AND right(regexp_replace(customer->>'phone','\\D','','g'),4)=$2`,
    [id, digits ?? null, email ?? null],
  );
  if (!order) {
    return {
      reply: "I couldn’t verify those details. Check the order ID and phone digits or ask for the office.",
      order: id,
      failures: failures + 1,
      reason: failures >= 2 ? "Verification help" : undefined,
    };
  }
  const lines = [
    "Here’s your order.",
    "Order ID · " + id,
    "Status · " + order.status[0].toUpperCase() + order.status.slice(1),
  ];
  if (order.status === "scheduled") lines.push("When · " + dayLabel(order.day) + ", " + order.window_label);
  if (order.status === "awaiting parts") lines.push("We can arrange a visit once the part arrives.");
  return { reply: lines.join("\n"), source: "Verified order", failures: 0 };
}
