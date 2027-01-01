"use client";

import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { choiceMessage } from "@/lib/choices";
import type { Draft } from "@/lib/visit-rules";
import type { ChatSummary, Message, OpenChat } from "@/lib/chats";
import styles from "./chat.module.css";

import Brand, { Mark } from "./brand";
import ChatList, { foldKey, setFolded, useFolded } from "./chat-list";
import ReplyText from "./reply-text";
import { ChatSkeleton, InlineScript } from "./skeleton";
import VisitForm from "./visit-form";
import {
  ArrowUp,
  ArrowUpRight,
  Bot,
  CalendarCheck2,
  Check,
  Copy,
  FileText,
  Headset,
  MapPin,
  PackageSearch,
  PanelLeft,
  Phone,
  SquarePen,
  Tag,
  X,
} from "lucide-react";

const resume = "Back to the assistant";
const openKey = "tidewell-open-chat";
// The server can't see browser storage. This sets the same attributes React sets once it starts.
const beforePaint = `try{var d=document.currentScript.parentElement.dataset;
if(sessionStorage.getItem("${openKey}"))d.opening="true";
if(localStorage.getItem("${foldKey}")==="yes")d.folded="true"}catch(e){}`;
const noUpdates = () => () => {};
const shortcuts = [
  { label: "Visit prices", Icon: Tag },
  { label: "Service areas", Icon: MapPin },
  { label: "Order status", Icon: PackageSearch },
  { label: "Book a repair", Icon: CalendarCheck2 },
];

const Reply = memo(function Reply({
  message,
  onPick,
}: {
  message: Message;
  onPick?: (label: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message.body.replace(/^› /gm, "• "));
      setCopied(true);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  // The form and the reply already show these details, so keep the customer's bubble short.
  if (message.role === "user")
    return (
      <div className={styles.user}>
        {message.body.startsWith("Check this visit — ") ? "Check my visit details" : message.body}
      </div>
    );
  const source = message.source?.endsWith(".md") ? undefined : message.source;
  return (
    <article className={styles.bot}>
      {message.role === "staff" ? (
        <span className={styles.staff} aria-hidden="true">
          L
        </span>
      ) : (
        <Mark size={31} />
      )}
      <div>
        <strong>{message.role === "staff" ? "Lena from the office" : "Tidewell"}</strong>
        <ReplyText body={message.body} onPick={onPick} />
        <div className={styles.source}>
          {source && (
            <span>
              <FileText size={13} />
              {source}
            </span>
          )}
          <button
            type="button"
            onClick={copy}
            title="Copy reply"
            aria-label={copied ? "Copied" : "Copy reply"}
          >
            {copied ? <Check size={15} /> : <Copy size={14} />}
          </button>
          {failed && <small>Select the text to copy it.</small>}
        </div>
      </div>
    </article>
  );
});

function Sunrise() {
  return (
    <svg className={styles.sunrise} viewBox="0 0 120 76" aria-hidden="true">
      <defs>
        <clipPath id="sea">
          <path d="M15 0h90v48q-11 8-22 0t-22 0-22 0-24 0z" />
        </clipPath>
      </defs>
      <g clipPath="url(#sea)">
        <circle cx="60" cy="49" r="27" fill="#f4bf64" />
        <path
          stroke="#e3a340"
          strokeWidth="2.8"
          strokeLinecap="round"
          d="M60 4v8M16 35l8 3m80-3-8 3M35 13l5 7m45-7-5 7"
        />
      </g>
      <g stroke="#0c7d6d" strokeWidth="4" strokeLinecap="round" fill="none">
        <path d="M14 51q11.5-9 23 0t23 0 23 0 23 0" />
        <path d="M14 62q11.5-9 23 0t23 0 23 0 23 0" opacity=".65" />
      </g>
    </svg>
  );
}

async function load(id?: string | null, signal?: AbortSignal) {
  const response = await fetch("/api/chat" + (id ? "?chat=" + id : ""), { signal, cache: "no-store" });
  if (!response.ok) throw Error();
  return (await response.json()) as { chats: ChatSummary[]; chat?: OpenChat };
}

export default function QuickHelp() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState<Draft>();

  const [staff, setStaff] = useState(false);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [current, setCurrent] = useState<string>();
  // Narrow screens open the list over the chat. Wide screens keep it beside the chat unless folded.
  const [listShown, setListShown] = useState(false);
  const folded = useFolded();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(true);
  const [loading, setLoading] = useState(true);
  const returning = useSyncExternalStore(
    noUpdates,
    () => !!sessionStorage.getItem(openKey),
    () => false,
  );
  const [error, setError] = useState("");
  const [pending, setPending] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const justOpened = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const [retry, setRetry] = useState<string>();
  useEffect(() => {
    if (input.current) {
      input.current.style.height = "auto";
      input.current.style.height = input.current.scrollHeight + "px";
    }
  }, [text]);

  function show(chat?: OpenChat) {
    justOpened.current = true;
    setCurrent(chat?.id);
    setMessages(chat?.messages ?? []);
    setDraft(chat?.draft);
    setStaff(!!chat?.staff);
    setEditing(false);
    setRetry(undefined);
    setError("");
    if (chat) sessionStorage.setItem(openKey, chat.id);
    else sessionStorage.removeItem(openKey);
  }

  useEffect(() => {
    const controller = new AbortController();
    // A refresh returns to the chat that was open in this tab.
    load(sessionStorage.getItem(openKey), controller.signal)
      .then((data) => {
        setChats(data.chats);
        if (data.chat) show(data.chat);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Couldn’t load your earlier chats. Try refreshing.");
      })
      .finally(() => {
        if (controller.signal.aborted) return;
        setBusy(false);
        setLoading(false);
      });
    return () => controller.abort();
  }, []);

  // Look for office replies while a chat is with staff and the page is visible.
  const waiting = chats.some((chat) => chat.office);
  useEffect(() => {
    if (!waiting || busy) return;
    const controller = new AbortController();
    let checking = false;
    const check = async () => {
      if (document.hidden || checking) return;
      checking = true;
      try {
        // A summary check avoids downloading and marking the whole transcript read every 8s.
        const latest = await load(null, controller.signal);
        const open = latest.chats.find((c) => c.id === current);
        const previous = chats.find((c) => c.id === current);
        if (open && (open.unread || open.updated !== previous?.updated)) {
          const data = await load(current, controller.signal);
          if (controller.signal.aborted) return;
          if (data.chat) {
            const chat = data.chat;
            setStaff(chat.staff);
            setMessages((shown) => (chat.messages.length > shown.length ? chat.messages : shown));
          }
          setChats(data.chats);
        } else if (!controller.signal.aborted && JSON.stringify(latest.chats) !== JSON.stringify(chats)) {
          setChats(latest.chats);
        }
      } catch {
        // Keep the current conversation visible while offline.
      } finally {
        checking = false;
      }
    };
    const timer = setInterval(check, 8000);
    document.addEventListener("visibilitychange", check);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [waiting, busy, current, chats]);

  useEffect(() => {
    const panel = log.current;
    if (!panel || loading) return;
    const target = panel.querySelector("[data-visit]:last-child");
    const showingForm = target?.querySelector("form");
    const previous = target?.previousElementSibling;
    let top = panel.scrollHeight;
    if (showingForm && previous instanceof HTMLElement) {
      const firstPrompt = !draft?.name && !draft?.day && !draft?.window;
      top = (firstPrompt ? showingForm : previous).offsetTop - 12;
    }
    // A chat that was just opened starts at its latest message. New messages scroll into view.
    const smooth = !justOpened.current && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    justOpened.current = false;
    panel.scrollTo({ top, behavior: smooth ? "smooth" : "instant" });
  }, [messages, pending, draft, loading]);

  useEffect(() => {
    if (editing) log.current?.querySelector("[data-visit] form")?.scrollIntoView({ block: "start" });
  }, [editing]);

  const send = useCallback(
    async (message: string, extra: Record<string, unknown> = {}) => {
      if (busy || !message.trim()) return;
      setBusy(true);
      setError("");
      setPending(message);
      setRetry(undefined);
      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message, chat: current, ...extra }),
        });
        const data = await response.json();
        if (!response.ok) {
          if (!Object.keys(extra).length) setRetry(message);
          setError(data.error || "Please check your details and try again.");
          return;
        }
        setMessages((prev) => [
          ...prev,
          { role: "user", body: data.message },
          // Staff answer later, so a message to them has no instant reply.
          ...(data.reply
            ? [
                {
                  role: "assistant" as const,
                  body: data.reply,
                  source: data.source,
                  showsVisit: data.showsVisit,
                },
              ]
            : []),
        ]);
        setCurrent(data.chat);
        setStaff(data.staff);
        sessionStorage.setItem(openKey, data.chat);
        setChats((previous) =>
          [data.summary, ...previous.filter((chat) => chat.id !== data.chat)].slice(0, 50),
        );
        setDraft(data.draft);
        if (data.showsVisit && innerWidth <= 720) input.current?.blur();
        if (data.showsVisit || !data.draft) setEditing(false);
        setText("");
      } catch {
        setError("Connection interrupted. Refresh to check your last request before retrying.");
      } finally {
        setPending("");
        if (innerWidth > 720 && !extra.details)
          requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
        setBusy(false);
      }
    },
    [busy, current],
  );

  const pick = useCallback((label: string) => send(choiceMessage(label)), [send]);

  function toggleList(open: boolean) {
    if (matchMedia("(max-width: 920px)").matches) setListShown(open);
    else setFolded(!open);
  }

  function newChat() {
    show();
    setText("");
    setListShown(false);
  }

  async function openChat(id: string) {
    setListShown(false);
    if (id === current) return;
    setBusy(true);
    try {
      const data = await load(id);
      setChats(data.chats);
      show(data.chat);
      setText("");
    } catch {
      setError("Couldn’t open that chat. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function removeChat(id: string) {
    if (!confirm("Remove this chat from your browser? You won’t be able to open it again.")) return;
    setBusy(true);
    try {
      const response = await fetch("/api/chat?chat=" + id, { method: "DELETE" });
      if (!response.ok) throw Error();
      setChats((all) => all.filter((chat) => chat.id !== id));
      if (id === current) show();
    } catch {
      setError("Couldn’t remove that chat. Try again.");
    } finally {
      setBusy(false);
    }
  }
  const unread = chats.reduce((total, chat) => total + chat.unread, 0);
  const welcome = !messages.length && !pending;
  const visitIndex = draft ? messages.findLastIndex((item) => item.showsVisit) : -1;
  const split = visitIndex < 0 ? messages.length : visitIndex + 1;
  const replies = messages.map((item, i) => (
    <Reply
      message={item}
      key={i}
      onPick={
        busy ||
        staff ||
        (i !== messages.length - 1 &&
          (item.source === "Verified order" || item.body.includes("› Keep my visit")))
          ? undefined
          : pick
      }
    />
  ));
  return (
    <div
      className={styles.app}
      data-folded={folded}
      data-opening={loading && returning}
      suppressHydrationWarning
    >
      <InlineScript html={beforePaint} />
      <ChatList
        chats={chats}
        current={current}
        shown={listShown}
        loading={loading}
        busy={busy}
        onOpen={openChat}
        onNew={newChat}
        onRemove={removeChat}
        onClose={() => toggleList(false)}
      />
      <div className={styles.page}>
        <header className={styles.header}>
          <div className={styles.lead}>
            <button
              type="button"
              className={styles.menu}
              onClick={() => toggleList(true)}
              title="Show chats"
              aria-controls="chat-list"
              aria-expanded={listShown}
              aria-label={unread ? "Show chats, new reply from the office" : "Show chats"}
            >
              <PanelLeft size={18} />
              {unread > 0 && <i />}
            </button>
            <Brand />
          </div>
          <div>
            <a href="tel:+15550100100" aria-label="Call the office at (555) 010-0100">
              <Phone size={17} />
              <span>(555) 010-0100</span>
            </a>
            {(!welcome || loading) && (
              <button
                type="button"
                className={loading ? styles.whenOpening : undefined}
                disabled={busy}
                onClick={newChat}
              >
                <SquarePen size={16} />
                New chat
              </button>
            )}
          </div>
        </header>
        {loading && <ChatSkeleton />}
        <main className={styles.panel} data-welcome={welcome} aria-label="Tidewell customer chat">
          {welcome ? (
            <div className={styles.welcome}>
              <Sunrise />
              <h1>
                How can we <em>help?</em>
              </h1>
              <p>Ask about appliance repairs, pricing or a visit in Harlow Bay.</p>
            </div>
          ) : (
            <div ref={log} className={styles.log} role="log" aria-live="polite">
              {replies.slice(0, split)}
              {/* Keep the form mounted between turns so unsent field edits survive side questions. */}
              <div data-visit={visitIndex >= 0 ? "true" : undefined}>
                {draft &&
                  visitIndex >= 0 &&
                  (draft.confirm && !editing ? (
                    <div className={styles.review}>
                      <button
                        disabled={busy}
                        onClick={() =>
                          send(draft.reschedule ? "Confirm new time" : "Confirm booking", {
                            confirmation: draft.confirm,
                          })
                        }
                      >
                        <CalendarCheck2 size={17} />{" "}
                        {draft.reschedule ? "Confirm new time" : "Confirm booking"}
                      </button>
                      <button disabled={busy} onClick={() => setEditing(true)}>
                        Edit
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => send(draft.reschedule ? "Keep my visit" : "Cancel")}
                      >
                        {draft.reschedule ? "Keep my visit" : "Cancel"}
                      </button>
                    </div>
                  ) : (
                    <VisitForm
                      key={draft.reschedule ?? current}
                      draft={draft}
                      busy={busy}
                      onCheck={(details) =>
                        draft.reschedule
                          ? send("Review my new time", {
                              reschedule: {
                                token: draft.reschedule,
                                day: details.day,
                                window: details.window,
                              },
                            })
                          : send("Check my visit details", { details })
                      }
                      onCancel={() => send(draft.reschedule ? "Keep my visit" : "Cancel")}
                    />
                  ))}
              </div>
              {replies.slice(split)}
              {pending ? (
                <>
                  <div className={styles.user}>{pending}</div>
                  {!staff && (
                    <div className={styles.thinking} role="status">
                      <Mark size={31} /> <span>Tidewell is typing</span>
                      <i />
                      <i />
                      <i />
                    </div>
                  )}
                </>
              ) : null}
            </div>
          )}
          {error && (
            <div role="alert" className={styles.error}>
              {error}
              {retry && (
                <button onClick={() => send(retry)} disabled={busy}>
                  Retry
                </button>
              )}
              <button onClick={() => setError("")} aria-label="Dismiss error">
                <X size={15} />
              </button>
            </div>
          )}
          {staff && (
            <p className={styles.live}>
              <Headset size={15} /> You’re chatting with the office. Replies will appear here.
            </p>
          )}
          <form
            className={styles.compose}
            onSubmit={(e) => {
              e.preventDefault();
              void send(text.trim());
            }}
          >
            <textarea
              aria-label="Message"
              placeholder={
                welcome ? "What can we help you with?" : staff ? "Message the office…" : "Message Tidewell…"
              }
              maxLength={1000}
              value={text}
              ref={input}
              rows={1}
              readOnly={busy}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <div className={styles.actions}>
              {!welcome && !staff && (visitIndex < 0 || split < messages.length) && (
                <button
                  className={styles.book}
                  type="button"
                  onClick={() => {
                    if (visitIndex < 0) send(choiceMessage("Book a repair"));
                    else log.current?.querySelector("[data-visit]")?.scrollIntoView({ block: "center" });
                  }}
                  disabled={busy}
                >
                  <CalendarCheck2 size={16} />
                  {visitIndex < 0 ? "Book a repair" : "Resume booking"}
                </button>
              )}
              {staff ? (
                <button type="button" aria-label={resume} onClick={() => send(resume)} disabled={busy}>
                  <Bot size={16} />
                  <span>{resume}</span>
                </button>
              ) : (
                <button
                  type="button"
                  aria-label="Ask the office"
                  onClick={() => send("Speak to a person")}
                  disabled={busy}
                >
                  <Headset size={16} />
                  <span>Ask the office</span>
                </button>
              )}
              {text.length >= 850 && <small>{text.length}/1000</small>}
              <button type="submit" aria-label="Send message" disabled={busy || !text.trim()}>
                <ArrowUp size={21} />
              </button>
            </div>
          </form>
          {welcome && (
            <div className={styles.shortcuts}>
              {shortcuts.map(({ label, Icon }) => (
                <button key={label} disabled={busy} onClick={() => send(choiceMessage(label))}>
                  <span>
                    <Icon size={19} />
                  </span>
                  {label}
                  <ArrowUpRight size={15} />
                </button>
              ))}
            </div>
          )}
        </main>
        <footer className={styles.bottom}>
          Tidewell AI assistant <span>·</span> Your chats stay in this browser and are saved for our support
          team.
        </footer>
      </div>
    </div>
  );
}
