import Link from "next/link";
import { db } from "@/lib/db";
import type { Details } from "@/lib/booking";
import styles from "./dashboard.module.css";

type Entry = {
  id: string;
  updated: Date;
  preview: string;
  reason?: string;
  summary?: string;
  contact?: string;
  technician?: string;
  customer?: Details;
  visit?: string;
};
type Transcript = { id: string; role: string; body: string; source?: string; created_at: Date };
const tabs = ["Conversations", "Handoffs", "Bookings"] as const;

function time(date: Date) {
  return (
    date.toLocaleString("en-GB", {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }) + " UTC"
  );
}

// This component is rendered only after page.tsx validates the server session.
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
  const active = tabs.find((t) => t === tab) ?? tabs[0];
  const pool = db();
  const [chats, handovers, bookings] = await Promise.all([
    pool.query<Entry>(`SELECT c.id,c.updated_at AS updated, (SELECT left(body,150) FROM messages
      WHERE chat=c.id AND role='user' ORDER BY id DESC LIMIT 1) AS preview
      FROM conversations c ORDER BY c.updated_at DESC`),
    pool.query<Entry>(
      `SELECT chat AS id,updated_at AS updated,reason,summary,contact FROM handoffs ORDER BY updated_at DESC`,
    ),
    pool.query<Entry>(`SELECT chat AS id, id AS visit, created_at AS updated, customer,technician
      FROM visits WHERE chat IS NOT NULL ORDER BY visit_day,window_label`),
  ]);
  const sections = { Conversations: chats.rows, Handoffs: handovers.rows, Bookings: bookings.rows };
  const list = sections[active];
  const current = list.find((item) => (item.visit || item.id) === selected) ?? list[0];
  const transcript = current
    ? (
        await pool.query<Transcript>(
          "SELECT id,role,body,created_at,source FROM messages WHERE chat=$1 ORDER BY id",
          [current.id],
        )
      ).rows
    : [];
  const job = current?.customer;
  return (
    <main className={styles.dashboard}>
      <div className={styles.head}>
        <div>
          <p className="eyebrow">Tidewell · Staff</p>
          <h1>Support inbox</h1>
        </div>
        <form action="/staff/session" method="post">
          <input type="hidden" name="intent" value="logout" />
          <span>{email}</span>
          <button>Sign out</button>
        </form>
      </div>
      {error && <p role="alert">Sign out failed. Please try again.</p>}
      <nav aria-label="Staff views">
        {tabs.map((t) => (
          <Link
            key={t}
            href={"/staff?tab=" + t}
            prefetch={false}
            aria-current={t === active ? "page" : undefined}
          >
            {t} <b>{sections[t].length}</b>
          </Link>
        ))}
        <a
          className={styles.refresh}
          href={"/staff?tab=" + active + (current ? "&item=" + (current.visit || current.id) : "")}
        >
          Refresh
        </a>
      </nav>
      {!current ? (
        <div className={styles.empty}>
          <h2>No {active.toLowerCase()} yet</h2>
          <p>
            {active === "Bookings"
              ? "Confirmed visits from chat will appear here."
              : active === "Handoffs"
                ? "Requests for the office will appear here with the conversation."
                : "Customer conversations will appear here as they come in."}
          </p>
        </div>
      ) : (
        <div className={styles.grid}>
          <aside aria-label={active}>
            {list.map((item) => (
              <Link
                key={item.visit || item.id}
                prefetch={false}
                href={"/staff?tab=" + active + "&item=" + (item.visit || item.id)}
                aria-current={current === item ? "page" : undefined}
              >
                <small>
                  {item.customer ? item.customer.day + " · " + item.customer.window : time(item.updated)}
                </small>
                <strong>{item.customer?.name || item.reason || "Chat " + item.id.slice(0, 6)}</strong>
                <span>{item.preview || item.contact || item.customer?.appliance || "No contact yet"}</span>
              </Link>
            ))}
          </aside>
          <section>
            {current.reason && (
              <div className={styles.info}>
                <h2>{current.reason}</h2>
                <p>{current.summary}</p>
                <strong>{current.contact || "Waiting for contact details"}</strong>
              </div>
            )}
            {job && (
              <div className={styles.info}>
                <h2>
                  {job.day} · {job.window}
                </h2>
                <p>
                  {job.name} · {job.phone}
                  <br />
                  {job.address}
                </p>
                <p>
                  {job.brand} {job.appliance} · {job.fault}
                </p>
                <strong>Technician · {current.technician}</strong>
              </div>
            )}
            <h2>Conversation</h2>
            {transcript.map((m) => (
              <article key={m.id}>
                <strong>{m.role === "user" ? "Customer" : "Tidewell"}</strong>
                <small> · {time(m.created_at)}</small>
                <p>{m.body}</p>
                {m.source && <small>{m.source}</small>}
              </article>
            ))}
          </section>
        </div>
      )}
    </main>
  );
}
