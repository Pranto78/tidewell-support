import { publicConfig, readConfig, type PublicConfig } from "@/lib/ai-config";
import { db } from "@/lib/db";
import type { Details } from "@/lib/visit-rules";
import Workspace from "./workspace";
import { Suspense } from "react";

export type Entry = {
  id: string;
  updated: Date;
  preview?: string;
  messages?: number;
  status?: string;
  reason?: string;
  summary?: string;
  contact?: string;
  customer?: Details & { reference?: string };
  technician?: string;
  visit?: string;
  reschedules?: number;
};
export type Transcript = { id: string; role: string; body: string; source?: string; created_at: Date };
export type Day = { label: string; values: number[] };
export type DashboardProps = {
  email: string;
  error?: boolean;
  active: "Dashboard" | "Conversations" | "Handoffs" | "Bookings" | "AI Config";
  config?: PublicConfig;
  list: Entry[];
  owed: number;
  counts?: { bookings: number; handoffs: number };
  selected?: Entry;
  transcript: Transcript[];
  schedule: Day[];
  activity: Day[];
  statuses: { status: string; count: number }[];
  refreshed: string;
};

// StaffPage checks the database session before this component can read any records.
export default async function Dashboard({
  email,
  tab,
  selected,
  error,
}: {
  email: string;
  tab?: string;
  selected?: string;
  error?: boolean;
}) {
  const active =
    tab === "Conversations" || tab === "Handoffs" || tab === "Bookings" || tab === "AI Config"
      ? tab
      : "Dashboard";
  return (
    <Suspense
      fallback={
        <Workspace
          initial
          email={email}
          active={active}
          list={[]}
          owed={0}
          schedule={[]}
          activity={[]}
          statuses={[]}
          transcript={[]}
          refreshed=""
        />
      }
    >
      <Data email={email} active={active} selected={selected} error={error} />
    </Suspense>
  );
}

async function Data({
  email,
  active,
  selected,
  error,
}: Pick<DashboardProps, "email" | "active" | "error"> & { selected?: string }) {
  const pool = db();
  const home = active === "Dashboard";
  const records = {
    Conversations: `SELECT c.id,c.updated_at AS updated,m.preview,m.messages,
      CASE WHEN h.chat IS NOT NULL THEN 'Handoff'
        WHEN EXISTS(SELECT 1 FROM visits v WHERE v.chat=c.id AND v.cancelled_at IS NULL) THEN 'Booked'
        WHEN EXISTS(SELECT 1 FROM visits v WHERE v.chat=c.id) THEN 'Cancelled'
        ELSE 'Chat' END AS status
      FROM conversations c
      LEFT JOIN handoffs h ON h.chat=c.id
      JOIN LATERAL (SELECT count(*)::int AS messages,
        left((array_agg(body ORDER BY id DESC) FILTER (WHERE role='user'))[1],180) AS preview
        FROM messages WHERE chat=c.id) m ON true ORDER BY c.updated_at DESC`,
    Handoffs: `SELECT h.chat AS id,h.updated_at AS updated,h.reason,h.summary,h.contact,
        CASE WHEN coalesce((c.state->>'needsReply')::boolean,true) THEN 'Needs reply' ELSE 'Replied' END AS status
      FROM handoffs h JOIN conversations c ON c.id=h.chat ORDER BY h.updated_at DESC`,
    Bookings: `SELECT chat AS id,id AS visit,created_at AS updated,customer,technician,reschedules,
        CASE WHEN cancelled_at IS NOT NULL THEN 'Cancelled' WHEN reschedules>0 THEN 'Rescheduled' ELSE 'Scheduled' END AS status
      FROM visits WHERE chat IS NOT NULL ORDER BY created_at DESC,visit DESC`,
  };
  // Only the overview needs charts. Other tabs load their own records and the sidebar badge.
  const [entries, totals, visits, traffic, orders, config] = await Promise.all([
    active === "AI Config" ? null : pool.query<Entry>(records[home ? "Conversations" : active]),
    active === "Handoffs"
      ? null
      : pool.query(`SELECT
      count(*) FILTER (WHERE coalesce((c.state->>'needsReply')::boolean,true))::int AS owed,
      count(*)::int AS handoffs
      ${home ? ", (SELECT count(*)::int FROM visits WHERE chat IS NOT NULL AND cancelled_at IS NULL) AS bookings" : ""}
      FROM handoffs h JOIN conversations c ON c.id=h.chat`),
    home &&
      pool.query<Day>(`SELECT to_char(d.day,'DD Mon') AS label,
      ARRAY[count(*) FILTER (WHERE window_label='08:00-12:00'),
        count(*) FILTER (WHERE window_label='12:00-16:00'),
        count(*) FILTER (WHERE window_label='16:00-19:00')]::int[] AS values
      FROM generate_series(date '2026-12-01',date '2026-12-31','1 day') AS d(day)
      LEFT JOIN visits v ON v.visit_day=d.day::date AND v.cancelled_at IS NULL GROUP BY d.day ORDER BY d.day`),
    home &&
      pool.query<Day>(`WITH days AS (
        SELECT (now() AT TIME ZONE 'UTC')::date - i AS day FROM generate_series(0,13) i
      ), events AS (
        SELECT (created_at AT TIME ZONE 'UTC')::date AS day,role FROM messages
        WHERE created_at >= now()-interval '15 days'
      )
      SELECT to_char(days.day,'DD Mon') AS label,
        ARRAY[count(*) FILTER (WHERE role='user'),count(*) FILTER (WHERE role='assistant')]::int[] AS values
      FROM days LEFT JOIN events USING (day) GROUP BY days.day ORDER BY days.day`),
    home &&
      pool.query<{ status: string; count: number }>(
        "SELECT status,count(*)::int AS count FROM orders GROUP BY status ORDER BY count(*) DESC,status",
      ),
    active === "AI Config" ? readConfig(pool) : null,
  ]);
  const list = entries?.rows ?? [];
  const current = selected ? list.find((e) => (e.visit || e.id) === selected) : undefined;
  const transcript = current
    ? (
        await pool.query<Transcript>(
          "SELECT id,role,body,source,created_at FROM messages WHERE chat=$1 ORDER BY id",
          [current.id],
        )
      ).rows
    : [];
  return (
    <Workspace
      config={config ? publicConfig(config) : undefined}
      email={email}
      error={error}
      active={active}
      list={list}
      owed={totals?.rows[0].owed ?? list.filter((h) => h.status === "Needs reply").length}
      counts={home ? totals?.rows[0] : undefined}
      selected={current}
      transcript={transcript}
      schedule={visits ? visits.rows : []}
      activity={traffic ? traffic.rows : []}
      statuses={orders ? orders.rows : []}
      refreshed={new Date().toISOString()}
    />
  );
}
