import { readFile } from "node:fs/promises";
import { parse } from "csv-parse/sync";
import type { Pool } from "pg";
import { latestOrderStatuses } from "../lib/orders";
import { parseCoverage } from "../lib/visit-rules";

const approved = [
  "company/about-tidewell",
  "company/appliances-we-service",
  "company/holiday-closures",
  "company/service-areas",
  "marketing/faq",
  "marketing/blog-2025-11-winter-dryer-tips",
  "operations/booking-guide",
  "operations/emergency-and-safety",
  "operations/parts-and-ordering",
  "operations/troubleshooting-tips",
  "policies/cancellation-and-rescheduling",
  "policies/complaints-and-escalation",
  "policies/data-privacy",
  "policies/refund-policy",
  "policies/warranty-policy",
  "pricing/payment-methods",
  "pricing/price-list-march-2026",
  "pricing/promotions",
  "pricing/tidewell-care-plan",
];

export async function importData(pool: Pool) {
  const docs = await Promise.all(
    approved.map(async (name) => {
      const source = name + ".md";
      let body = (await readFile("tidewell-data-pack/docs/" + source, "utf8"))
        .replace(/\r/g, "")
        .replace(/<!--[\s\S]*?-->/g, "")
        .trim();
      if (name === "marketing/faq") {
        body = body
          .split("\n\n")
          .filter((p) => !/30-day warranty|applies to every visit/i.test(p))
          .join("\n\n");
      }
      if (/system note|100% discount|30-day warranty/i.test(body)) throw Error("Unsafe source " + source);
      return { source, body };
    }),
  );
  // The booking form reads its neighbourhoods from this document.
  const { areas } = parseCoverage(docs.find((d) => d.source === "company/service-areas.md")!.body);
  if (!["A", "B"].every((zone) => areas.some((a) => a.zone === zone))) throw Error("Check service areas");
  const rows = parse<Record<string, string>>(await readFile("tidewell-data-pack/orders.csv"), {
    columns: true,
    bom: true,
    skip_empty_lines: true,
    trim: true,
  });
  const statuses = latestOrderStatuses(
    rows.map((r) => ({
      order_id: r.order_id,
      status: r.status,
      updated_at: r.updated_at,
    })),
  );
  const places = new Map<string, number>();
  const orders = [...statuses].map(([id, { updated, status }]) => {
    const record = rows.find((r) => r.order_id.toUpperCase() === id && r.updated_at === updated)!;
    const phone = record.phone.replace(/\D/g, "").slice(-4);
    const scheduled = status === "scheduled";
    const day = scheduled
      ? new Date(record.scheduled_date + " 00:00:00 UTC").toISOString().slice(0, 10)
      : null;
    const window = scheduled ? record.time_window.padStart(11, "0") : null;
    const tech = scheduled ? record.technician || (id === "TW-1069" ? "Grace Lin" : "") : null;
    const key = [day, window, tech].join("/");
    const place = (places.get(key) ?? 0) + 1;
    if (scheduled) {
      if (!tech || !window || place > 2 || !day?.startsWith("2026-12-"))
        throw Error("Invalid scheduled visit");
      places.set(key, place);
    }
    return {
      id,
      status,
      phone: phone || null,
      email: phone ? null : record.email.toLowerCase(),
      day,
      window_label: window,
      tech,
      place,
    };
  });
  if (orders.length !== 70 || orders.filter((o) => o.day).length !== 15)
    throw Error("Unexpected order totals");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(await readFile("scripts/schema.sql", "utf8"));
    await client.query(
      `INSERT INTO documents SELECT * FROM jsonb_to_recordset($1) AS d(source text, body text)
      ON CONFLICT(source) DO UPDATE SET body=excluded.body`,
      [JSON.stringify(docs)],
    );
    await client.query(
      `INSERT INTO orders SELECT * FROM jsonb_to_recordset($1)
      AS o(id text, status text, phone text, email text, day date, window_label text)
      ON CONFLICT(id) DO UPDATE SET status=excluded.status, last_four=excluded.last_four,
      fallback_email=excluded.fallback_email,visit_day=excluded.visit_day,window_label=excluded.window_label`,
      [JSON.stringify(orders)],
    );
    await client.query(
      `INSERT INTO visits(order_id,technician,visit_day,window_label,place)
      SELECT id,tech,day,window_label,place FROM jsonb_to_recordset($1)
      AS o(id text, tech text, day date, window_label text, place int) WHERE day IS NOT NULL
      ON CONFLICT(order_id) DO NOTHING`,
      [JSON.stringify(orders)],
    );
    const {
      rows: [counts],
    } = await client.query(`SELECT (SELECT count(*) FROM documents) docs,
      (SELECT count(*) FROM orders) orders, (SELECT count(*) FROM visits WHERE order_id IS NOT NULL) reserved`);
    if (+counts.docs !== 19 || +counts.orders !== 70 || +counts.reserved !== 15)
      throw Error("Check seed totals");
    await client.query("COMMIT");
    console.log("Verified database totals", counts);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
