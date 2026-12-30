import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "csv-parse/sync";
import { z } from "zod";
import { latestOrderStatuses } from "../lib/orders";

const csv = readFileSync("tidewell-data-pack/orders.csv", "utf8");
const orderRow = z.object({
  order_id: z.string(),
  updated_at: z.string(),
  status: z.string(),
});
const rows = orderRow.array().parse(parse(csv, { columns: true, bom: true, skip_empty_lines: true }));
const orders = latestOrderStatuses(rows);
const counts: Record<string, number> = {};
for (const { status } of orders.values()) {
  counts[status] = (counts[status] ?? 0) + 1;
}

assert.equal(rows.length, 72);
assert.equal(orders.size, 70);
assert.deepEqual(counts, {
  completed: 47,
  scheduled: 15,
  "in progress": 4,
  cancelled: 3,
  "awaiting parts": 1,
});
console.log("Verified 72 rows and 70 distinct orders.", counts);
