type ExportRow = { order_id: string; updated_at: string; status: string };

export function latestOrderStatuses(rows: ExportRow[]) {
  const latest = new Map<string, { updated: string; status: string }>();
  for (const row of rows) {
    const id = row.order_id.trim().toUpperCase();
    const updated = row.updated_at.trim();
    if (!/^TW-\d+$/.test(id) || !/^\d{4}-\d{2}-\d{2}$/.test(updated)) {
      throw new Error("Invalid order ID or update date");
    }
    const prior = latest.get(id);
    if (prior && prior.updated >= updated) continue;
    const status = row.status.trim().toLowerCase().replaceAll("-", " ");
    latest.set(id, {
      updated,
      status: status === "done" ? "completed" : status === "canceled" ? "cancelled" : status,
    });
  }
  return latest;
}
