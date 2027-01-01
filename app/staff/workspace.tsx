"use client";

import {
  startTransition,
  useOptimistic,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDownWideNarrow,
  ArrowRight,
  CalendarCheck2,
  Cpu,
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
  SendHorizontal,
  SlidersHorizontal,
  UserRound,
  X,
} from "lucide-react";
import type { DashboardProps, Entry } from "./dashboard";
import Brand, { Mark } from "../brand";
import Skeleton from "./dashboard-skeleton";
import Charts from "./charts";
import AIConfig from "./ai-config-form";
import css from "./dashboard.module.css";

const views = ["Dashboard", "Conversations", "Handoffs", "Bookings", "AI Config"] as const;
const symbols = [LayoutDashboard, MessagesSquare, Headset, CalendarCheck2, Cpu];
const href = (tab: string) => (tab === "Dashboard" ? "/staff" : "/staff?tab=" + encodeURIComponent(tab));
const time = (value: Date | string) =>
  new Date(value).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
const label = (row: Entry) => row.customer?.name || "Guest " + row.id.slice(0, 6).toUpperCase();

const itemId = (row: Entry) => row.visit || row.id;
const itemHref = (tab: Tab, row: Entry) => "/staff?tab=" + tab + "&item=" + itemId(row);

function ReplyBox({ chat, onSent }: { chat: string; onSent: () => void }) {
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  async function send(event: FormEvent) {
    event.preventDefault();
    if (sending || !body.trim()) return;
    setSending(true);
    setError("");
    try {
      const response = await fetch("/staff/reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat, body }),
      });
      if (!response.ok) {
        setError((await response.json()).error);
        return;
      }
      setBody("");
      onSent();
    } catch {
      setError("The reply wasn’t sent. Please try again.");
    } finally {
      setSending(false);
    }
  }
  return (
    <form className={css.reply} onSubmit={send}>
      <label htmlFor="staff-reply">Reply to customer</label>
      <div>
        <textarea
          id="staff-reply"
          rows={2}
          maxLength={1000}
          value={body}
          placeholder="Write a reply…"
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <button aria-label="Send reply" disabled={sending || !body.trim()}>
          {sending ? <LoaderCircle size={18} className="spinning" /> : <SendHorizontal size={18} />}
        </button>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <small>It appears in the customer’s chat. The assistant stays quiet once you reply.</small>
      )}
    </form>
  );
}

function Details({
  current,
  transcript,
  onClose,
}: {
  current: Entry;
  transcript?: DashboardProps["transcript"];
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  async function dismiss() {
    const el = dialog.current;
    if (!el || !panel.current || el.dataset.closing) return;
    el.dataset.closing = "true";
    // Let the panel slide out before unmounting, even if the transcript is still loading.
    await Promise.allSettled(panel.current.getAnimations().map((animation) => animation.finished));
    if (el.open) onClose();
  }
  const job = current.customer;
  const router = useRouter();
  const handoff = !!current.reason;
  const count = transcript?.length;
  useLayoutEffect(() => {
    if (handoff && panel.current) panel.current.scrollTop = panel.current.scrollHeight;
  }, [handoff, count]);

  return (
    <dialog
      ref={dialog}
      className={css.drawer}
      aria-labelledby="thread-title"
      onCancel={(e) => {
        e.preventDefault();
        void dismiss();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) void dismiss();
      }}
    >
      <div ref={panel}>
        <div className={css.threadHead}>
          <div>
            <small>Conversation · {current.id.slice(0, 6)}</small>
            <h2 id="thread-title">{label(current)}</h2>
          </div>
          <button aria-label="Close conversation" className={css.icon} onClick={dismiss}>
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
                <b className={css.badge} data-state={current.status}>
                  {current.status}
                </b>{" "}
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
          {!transcript && (
            <div className={css.threadLoading} role="status" aria-label="Loading conversation">
              <span className="ghost" />
              <span className="ghost" />
              <span className="ghost" />
            </div>
          )}
          {transcript?.map((m) => (
            <article key={m.id} data-role={m.role}>
              <div>
                {m.role === "user" ? (
                  <UserRound size={20} />
                ) : m.role === "staff" ? (
                  <Headset size={20} />
                ) : (
                  <Mark size={23} />
                )}{" "}
                <b>{m.role === "user" ? "Customer" : m.role === "staff" ? "Lena (office)" : "Tidewell"}</b>
                <small>{time(m.created_at)} UTC</small>
              </div>
              <p>{m.body}</p>
              {m.source && <small>{m.source}</small>}
            </article>
          ))}
        </div>
        {handoff && transcript && <ReplyBox chat={current.id} onSent={() => router.refresh()} />}
      </div>
    </dialog>
  );
}

function Records({
  list,
  active,
  navigate,
  open,
}: {
  list: Entry[];
  active: Tab;
  navigate: (tab: Tab) => void;
  open: (row: Entry) => void;
}) {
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
      r.status,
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
          {!hand && (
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
                {(booking
                  ? ["Scheduled", "Rescheduled", "Cancelled"]
                  : ["Chat", "Handoff", "Booked", "Cancelled"]
                ).map((status) => (
                  <option key={status}>{status}</option>
                ))}
              </select>
              <ChevronDown size={14} />
            </label>
          )}
          <button
            type="button"
            className={css.icon}
            aria-label="Reverse sort order"
            title={
              booking
                ? reverse
                  ? "Show newest bookings first"
                  : "Show oldest bookings first"
                : "Reverse sort order"
            }
            aria-pressed={reverse}
            onClick={() => {
              setReverse(!reverse);
              setPage(0);
            }}
          >
            <ArrowDownWideNarrow size={17} />
          </button>
          {isHome && (
            <Link
              className={css.viewAll}
              onNavigate={(e) => {
                e.preventDefault();
                navigate("Conversations");
              }}
              prefetch={false}
              href={href("Conversations")}
            >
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
                data-cancelled={booking && r.status === "Cancelled"}
                prefetch={false}
                scroll={false}
                key={itemId(r)}
                href={itemHref(active, r)}
                onNavigate={(event) => {
                  event.preventDefault();
                  open(r);
                }}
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
                      <b className={css.badge + " " + css.below} data-state={r.status}>
                        {r.status}
                      </b>
                    </span>
                    <span>{r.customer.appliance}</span>
                    <span>{r.technician}</span>
                  </>
                ) : r.reason ? (
                  <>
                    <span>
                      {r.reason}
                      <b
                        className={`${css.badge} ${css.below}`}
                        data-state={r.status === "Replied" ? "Booked" : "Handoff"}
                      >
                        {r.status}
                      </b>
                    </span>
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

type Tab = DashboardProps["active"];

// Keep the current table, filters and scroll position until something actually changes.
function useLiveUpdates(version?: string, chat?: string) {
  const router = useRouter();
  useEffect(() => {
    if (!version) return;
    const controller = new AbortController();
    let checking = false;
    const until = Date.now() + 600000;
    async function check() {
      if (Date.now() >= until) return clearInterval(timer);
      if (checking || document.hidden) return;
      checking = true;
      try {
        const response = await fetch("/staff/changes" + (chat ? "?chat=" + chat : ""), {
          signal: controller.signal,
          cache: "no-store",
        });
        const changed =
          response.status === 401 || (response.ok && (await response.json()).version !== version);
        if (!controller.signal.aborted && changed) router.refresh();
      } catch {
        // Leave the view intact on a transient connection failure.
      } finally {
        checking = false;
      }
    }
    const timer = setInterval(check, chat ? 8000 : 15000);
    document.addEventListener("visibilitychange", check);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [version, chat, router]);
}

export default function Workspace(props: DashboardProps & { initial?: boolean }) {
  const { active, list, owed, selected, transcript, refreshed } = props;
  const [collapsed, setCollapsed] = useState(false);
  const router = useRouter();
  const [refreshing, refresh] = useTransition();
  const [view, show] = useOptimistic(active);
  const [drawer, setDrawer] = useOptimistic(selected);
  function changeDrawer(row?: Entry) {
    startTransition(() => {
      setDrawer(row);
      if (row) router.push(itemHref(active, row), { scroll: false });
      else router.replace(href(active), { scroll: false });
    });
  }
  const loading = props.initial || view !== active;
  function navigate(tab: Tab) {
    if (tab === view && !selected) return;
    startTransition(() => {
      show(tab);
      router.push(href(tab));
    });
  }
  const watching = active === "Bookings" && !selected;
  const version = watching
    ? [
        list.length,
        list.filter((r) => r.status === "Cancelled").length,
        list.reduce((n, r) => n + (r.reschedules ?? 0), 0),
      ].join(":")
    : selected?.reason
      ? (transcript.at(-1)?.id ?? "0")
      : undefined;
  useLiveUpdates(loading ? undefined : version, selected?.id);
  const home = active === "Dashboard";
  const metrics =
    home && !loading
      ? ([
          {
            title: "Conversations",
            icon: MessagesSquare,
            count: list.length,
            tab: "Conversations",
            caption: "Customer chats",
          },
          {
            title: "Messages",
            icon: MessageCircle,
            count: list.reduce((n, c) => n + (c.messages ?? 0), 0),
            tab: "Conversations",
            caption: "Sent and received",
          },
          {
            title: "Handoffs",
            icon: Headset,
            count: props.counts?.handoffs,
            tab: "Handoffs",
            caption: "Referred to staff",
          },
          {
            title: "Bookings",
            icon: CalendarCheck2,
            count: props.counts?.bookings,
            tab: "Bookings",
            caption: "Active chat bookings",
          },
        ] as const)
      : [];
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
                onNavigate={(e) => {
                  e.preventDefault();
                  navigate(name);
                }}
                aria-current={view === name ? "page" : undefined}
              >
                <Icon size={19} />
                <span>{name}</span>
                {name === "Handoffs" && owed > 0 && (
                  <i className={css.owed} aria-label={owed + " need a reply"}>
                    {owed}
                  </i>
                )}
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
          <h1>{view}</h1>
          <div className={css.sync}>
            <span>{!loading && <>Updated {time(refreshed).slice(-5)} UTC</>}</span>
            <button
              className={css.icon}
              title="Refresh"
              aria-label="Refresh"
              disabled={refreshing || loading}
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
        <div className={css.content} key={view} aria-busy={!!loading}>
          {loading ? (
            <Skeleton view={view} />
          ) : (
            <>
              {props.error && <p role="alert">Sign out failed. Please try again.</p>}
              {home && (
                <>
                  <div className={css.metrics}>
                    {metrics.map(({ title, icon: Icon, count, tab, caption }) => (
                      <Link
                        onNavigate={(e) => {
                          e.preventDefault();
                          navigate(tab);
                        }}
                        prefetch={false}
                        key={title}
                        href={href(tab)}
                        className={css.metric}
                      >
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
              {props.config ? (
                <AIConfig key={refreshed} config={props.config} />
              ) : (
                <Records list={list} active={active} navigate={navigate} open={changeDrawer} />
              )}
            </>
          )}
        </div>
      </div>
      {drawer && !loading && (
        <Details
          key={itemId(drawer)}
          current={drawer}
          transcript={selected && itemId(drawer) === itemId(selected) ? transcript : undefined}
          onClose={() => changeDrawer()}
        />
      )}
    </main>
  );
}
