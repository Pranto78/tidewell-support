import type { PoolClient } from "pg";

export const orderPattern = /\bTW[\s-]?(\d{4})\b/i;
export const emailPattern = /[\w.+-]+@[\w.-]+\.[a-z]{2,}/i;
export const verifyPrompt =
  "Please share the order ID (TW- followed by four digits) and the last four digits of the phone on the order. If there was no phone, use the order email instead.";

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
    `SELECT status, to_char(visit_day,'FMDD FMMonth YYYY') AS day, window_label FROM orders
     WHERE id=$1 AND ((last_four IS NOT NULL AND last_four=$2) OR (last_four IS NULL AND fallback_email=$3))`,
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
  const detail =
    order.status === "scheduled"
      ? " for " + order.day + ", " + order.window_label
      : order.status === "awaiting parts"
        ? ". We can arrange a visit once the part arrives"
        : "";
  return { reply: id + " is " + order.status + detail + ".", source: "Verified order", failures: 0 };
}
