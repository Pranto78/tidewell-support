"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link, { useLinkStatus } from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDownWideNarrow,
  ArrowRight,
  CalendarCheck2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Headset,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  MessageCircle,
  MessagesSquare,
  PanelLeft,
  RefreshCw,
  Search,
  SlidersHorizontal,
  UserRound,
  X,
} from "lucide-react";
import type { DashboardProps, Entry } from "./dashboard";
import Brand, { Mark } from "../brand";
import Charts from "./charts";
import css from "./dashboard.module.css";

const views = ["Dashboard", "Conversations", "Handoffs", "Bookings"] as const;
const symbols = [LayoutDashboard, MessagesSquare, Headset, CalendarCheck2];
const href = (tab: string) => (tab === "Dashboard" ? "/staff" : "/staff?tab=" + tab);
const time = (value: Date | string) =>
  new Date(value).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
const label = (row: Entry) => row.customer?.name || "Guest " + row.id.slice(0, 6).toUpperCase();

function Pending() {
  const { pending } = useLinkStatus();
  return pending ? <LoaderCircle size={16} className="spinning" /> : null;
}

function Details({
  current,
  transcript,
  onClose,
}: {
  current: Entry;
  transcript: DashboardProps["transcript"];
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const job = current.customer;
  return (
    <dialog
      ref={dialog}
      className={css.drawer}
      aria-labelledby="thread-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div>
        <div className={css.threadHead}>
          <div>
            <small>Conversation · {current.id.slice(0, 6)}</small>
            <h2 id="thread-title">{label(current)}</h2>
          </div>
          <button aria-label="Close conversation" className={css.icon} onClick={onClose}>
            <X size={19} />
          </button>
        </div>
        <div className={css.threadBody}>
          {current.reason && (
            <div className={css.note}>
              <h3>{current.reason}</h3>
              <p>{current.summary}</p>
              <b>{current.contact || "Waiting for contact details"}</b>
            </div>
          )}
          {job && (
            <div className={css.note}>
              <h3>
                {job.reference && job.reference + " · "}
                {job.day} · {job.window}
              </h3>
              <p>
                {job.name} · {job.phone}
                <br />
                {job.address}
              </p>
              <p>
                {job.brand} {job.appliance} · {job.fault}
              </p>
              <b>Technician · {current.technician}</b>
            </div>
          )}
          {transcript.map((m) => (
            <article key={m.id}>
              <div>
                {m.role === "user" ? <UserRound size={20} /> : <Mark size={23} />}{" "}
                <b>{m.role === "user" ? "Customer" : "Tidewell"}</b>
                <small>{time(m.created_at)} UTC</small>
              </div>
              <p>{m.body}</p>
              {m.source && <small>{m.source}</small>}
            </article>
          ))}
        </div>
      </div>
    </dialog>
  );
}

function Records({ list, active }: { list: Entry[]; active: DashboardProps["active"] }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const [reverse, setReverse] = useState(false);
  const [page, setPage] = useState(0);
  const isHome = active === "Dashboard";
  const booking = active === "Bookings",
    hand = active === "Handoffs";
  const filtered = list.filter((r) => {
    const plain = [
      label(r),
      r.preview,
      r.reason,
      r.contact,
      r.technician,
      r.customer?.appliance,
      r.customer?.address,
      r.customer?.day,
      r.customer?.reference,
    ]
      .join(" ")
      .toLowerCase();
    return plain.includes(search.trim().toLowerCase()) && (filter === "All" || r.status === filter);
  });
  if (reverse) filtered.reverse();
  const size = isHome ? 5 : 12;
  const current = Math.min(page, Math.max(0, Math.ceil(filtered.length / size) - 1));
  const rows = filtered.slice(current * size, (current + 1) * size);
  const columns = booking
    ? ["Customer", "Visit window", "Appliance", "Technician"]
    : hand
      ? ["Customer", "Handoff reason", "Contact", "Updated (UTC)"]
      : ["Customer", "Latest message", "Messages", "Activity", "Updated (UTC)"];
  return (
    <section className={css.records}>
      <div className={css.tools}>
        <h2>{isHome ? "Recent conversations" : active + " (" + list.length + ")"}</h2>
        <div>
          <label className={css.search}>
            <Search size={16} />
            <input
              type="search"
              aria-label="Search records"
              placeholder="Search…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
            />
          </label>
          {!booking && !hand && (
            <label className={css.select}>
              <SlidersHorizontal size={15} />
              <select
                value={filter}
                aria-label="Filter by activity"
                onChange={(e) => {
                  setFilter(e.target.value);
                  setPage(0);
                }}
              >
                <option value="All">All activity</option>
                <option>Chat</option>
                <option>Handoff</option>
                <option>Booked</option>
              </select>
              <ChevronDown size={14} />
            </label>
          )}
          <button
            type="button"
            className={css.icon}
            aria-label="Reverse sort order"
            title="Reverse sort order"
            aria-pressed={reverse}
            onClick={() => {
              setReverse(!reverse);
              setPage(0);
            }}
          >
            <ArrowDownWideNarrow size={17} />
          </button>
          {isHome && (
            <Link className={css.viewAll} prefetch={false} href={href("Conversations")}>
              View all <ArrowRight size={15} />
            </Link>
          )}
        </div>
      </div>
      {!rows.length ? (
        <div className={css.empty}>
          <MessageCircle size={28} />
          <h3>
            {list.length
              ? "No matching records"
              : "No " + (isHome ? "conversations" : active.toLowerCase()) + " yet"}
          </h3>
          <p>
            {list.length
              ? "Change your search or filter to see more."
              : booking
                ? "Confirmed chat bookings will appear here."
                : hand
                  ? "Requests for the office will appear here."
                  : "New customer chats will appear here."}
          </p>
        </div>
      ) : (
        <>
          <div className={css.table} data-short={booking || hand}>
            <div className={css.thead}>
              {columns.map((c) => (
                <span key={c}>{c}</span>
              ))}
              <span />
            </div>
            {rows.map((r) => (
              <Link
                className={css.row}
                prefetch={false}
                scroll={false}
                key={r.visit || r.id}
                href={"/staff?tab=" + active + "&item=" + (r.visit || r.id)}
              >
                <span>
                  <span className={css.guest}>
                    <UserRound size={16} />
                  </span>
                  {label(r)}
                </span>
                {r.customer ? (
                  <>
                    <span>
                      {r.customer.day} · {r.customer.window}
                    </span>
                    <span>{r.customer.appliance}</span>
                    <span>{r.technician}</span>
                  </>
                ) : r.reason ? (
                  <>
                    <span>{r.reason}</span>
                    <span>{r.contact || "Awaiting details"}</span>
                    <span>{time(r.updated)}</span>
                  </>
                ) : (
                  <>
                    <span>{r.preview}</span>
                    <span>{r.messages}</span>
                    <span>
                      <b className={css.badge} data-state={r.status}>
                        {r.status}
                      </b>
                    </span>
                    <span>{time(r.updated)}</span>
                  </>
                )}
                <span>
                  <Pending />
                  <ChevronRight size={16} />
                </span>
              </Link>
            ))}
          </div>
          {filtered.length > size && (
            <div className={css.pages}>
              {current * size + 1}–{Math.min(filtered.length, (current + 1) * size)} of {filtered.length}
              <button
                className={css.icon}
                aria-label="Previous page"
                disabled={!current}
                onClick={() => setPage(current - 1)}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                className={css.icon}
                aria-label="Next page"
                disabled={(current + 1) * size >= filtered.length}
                onClick={() => setPage(current + 1)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export default function Workspace(props: DashboardProps) {
  const { active, sections, selected, transcript, refreshed } = props;
  const [collapsed, setCollapsed] = useState(false);
  const router = useRouter();
  const [refreshing, refresh] = useTransition();
  const home = active === "Dashboard";
  const list = home ? sections.Conversations : sections[active];
  const metrics = [
    {
      title: "Conversations",
      icon: MessagesSquare,
      count: sections.Conversations.length,
      tab: "Conversations",
      caption: "Customer chats",
    },
    {
      title: "Messages",
      icon: MessageCircle,
      count: sections.Conversations.reduce((n, c) => n + (c.messages ?? 0), 0),
      tab: "Conversations",
      caption: "Sent and received",
    },
    {
      title: "Handoffs",
      icon: Headset,
      count: sections.Handoffs.length,
      tab: "Handoffs",
      caption: "Referred to staff",
    },
    {
      title: "Bookings",
      icon: CalendarCheck2,
      count: sections.Bookings.length,
      tab: "Bookings",
      caption: "Booked in chat",
    },
  ];
  return (
    <main className={css.shell} data-compact={collapsed}>
      <aside className={css.sidebar}>
        <div className={css.logo}>
          <Brand href="/staff" />
        </div>
        <small>Workspace</small>
        <nav aria-label="Staff views">
          {views.map((name, i) => {
            const Icon = symbols[i];
            return (
              <Link
                key={name}
                title={name}
                aria-label={name}
                href={href(name)}
                prefetch={false}
                aria-current={active === name ? "page" : undefined}
              >
                <Icon size={19} />
                <span>{name}</span>
                <Pending />
              </Link>
            );
          })}
        </nav>
        <div className={css.foot}>
          <Link href="/" aria-label="Customer chat" title="Customer chat">
            <ExternalLink size={18} />
            <span>Customer chat</span>
          </Link>
          <form method="post" action="/staff/session">
            <input name="intent" type="hidden" value="logout" />
            <button title="Sign out" aria-label="Sign out">
              <LogOut size={18} />
              <span>Sign out</span>
            </button>
          </form>
        </div>
      </aside>
      <div className={css.main}>
        <header className={css.header}>
          <button
            className={css.toggle}
            aria-label="Toggle sidebar"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
          >
            <PanelLeft size={19} />
          </button>
          <h1>{active}</h1>
          <div className={css.sync}>
            <span>Updated {time(refreshed).slice(-5)} UTC</span>
            <button
              className={css.icon}
              title="Refresh"
              aria-label="Refresh"
              disabled={refreshing}
              onClick={() => refresh(() => router.refresh())}
            >
              <RefreshCw size={16} className={refreshing ? "spinning" : ""} />
            </button>
          </div>
          <div className={css.person} title={props.email}>
            <b>L</b>
            <div>
              Lena<small>Support staff</small>
            </div>
          </div>
          <form className={css.mobileOut} method="post" action="/staff/session">
            <input name="intent" type="hidden" value="logout" />
            <button className={css.icon} title="Sign out" aria-label="Sign out">
              <LogOut size={17} />
            </button>
          </form>
        </header>
        <div className={css.content} key={active}>
          {props.error && <p role="alert">Sign out failed. Please try again.</p>}
          {home && (
            <>
              <div className={css.metrics}>
                {metrics.map(({ title, icon: Icon, count, tab, caption }) => (
                  <Link prefetch={false} key={title} href={href(tab)} className={css.metric}>
                    <div>
                      <span>
                        <Icon size={19} />
                      </span>
                      {title}
                      <ArrowRight size={16} />
                    </div>
                    <strong>{count}</strong>
                    <small>{caption}</small>
                  </Link>
                ))}
              </div>
              <Charts schedule={props.schedule} statuses={props.statuses} activity={props.activity} />
            </>
          )}
          <Records list={list} active={active} />
        </div>
      </div>
      {selected && (
        <Details
          current={selected}
          transcript={transcript}
          onClose={() => router.replace(href(active), { scroll: false })}
        />
      )}
    </main>
  );
}
