"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Draft } from "@/lib/booking";
import type { Message } from "@/lib/agent";
import styles from "./chat.module.css";

import Brand, { Mark } from "./brand";
import {
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  CalendarCheck2,
  Check,
  Copy,
  FileText,
  Headset,
  MapPin,
  PackageSearch,
  Phone,
  SquarePen,
  Tag,
  X,
} from "lucide-react";

const bookVisit = "Book a repair visit";
const shortcuts = [
  { label: "Visit prices", message: "How much is a visit?", Icon: Tag },
  { label: "Service areas", message: "Do you cover my area?", Icon: MapPin },
  { label: "Order status", message: "Check my order status", Icon: PackageSearch },
  { label: "Book a repair", message: bookVisit, Icon: CalendarCheck2 },
];

function Reply({ message }: { message: Message }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message.body);
      setCopied(true);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  if (message.role === "user") return <div className={styles.user}>{message.body}</div>;
  const source = message.source?.split("/").pop()?.replace(".md", "").replaceAll("-", " ");
  return (
    <article className={styles.bot}>
      <Mark size={31} />
      <div>
        <strong>Tidewell</strong>
        <p>{message.body}</p>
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
}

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

type Choices = { appliances: string[]; areas: string[]; windows: readonly string[] };

export default function QuickHelp({ appliances, areas, windows }: Choices) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState<Draft>();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [pending, setPending] = useState("");
  const [version, setVersion] = useState(0);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [retry, setRetry] = useState<string>();
  useEffect(() => {
    if (input.current) {
      input.current.style.height = "auto";
      input.current.style.height = input.current.scrollHeight + "px";
    }
  }, [text]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/chat", { signal: controller.signal, cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw Error();
        const data = await res.json();
        setMessages(data.messages);
        setDraft(data.draft);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Couldn’t load the earlier chat. Try refreshing.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const panel = log.current;
    if (!panel) return;
    const target = panel.querySelector("[data-visit]");
    const showingForm = target?.querySelector("form");
    const previous = target?.previousElementSibling;
    let top = panel.scrollHeight;
    if (showingForm && previous instanceof HTMLElement) {
      const firstPrompt = !draft?.name && !draft?.day && !draft?.window;
      top = (editing || firstPrompt ? showingForm : previous).offsetTop - 12;
    }
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches && messages.length > 0;
    panel.scrollTo({ top, behavior: smooth ? "smooth" : "instant" });
  }, [messages, pending, editing, draft]);

  async function send(message: string, extra: Record<string, unknown> = {}) {
    if (busy || !message.trim()) return;
    setBusy(true);
    setError("");
    setPending(message);
    setRetry(undefined);
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, ...extra }),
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
        { role: "assistant", body: data.reply, source: data.source },
      ]);
      setDraft(data.draft);
      if (data.draft && innerWidth <= 720) input.current?.blur();
      setEditing(false);
      setText("");
      setVersion((n) => n + 1);
    } catch {
      setError("Connection interrupted. Refresh to check your last request before retrying.");
    } finally {
      setPending("");
      if (innerWidth > 720 && !extra.details)
        requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
      setBusy(false);
    }
  }

  async function reset() {
    setBusy(true);
    try {
      const response = await fetch("/api/chat", { method: "DELETE" });
      if (!response.ok) throw Error();
      setMessages([]);
      setRetry(undefined);
      setText("");
      setDraft(undefined);
      setError("");
      setEditing(false);
    } catch {
      setError("Couldn’t start a new chat. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function checkVisit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    void send("Check my visit details", { details: data });
  }
  const welcome = !messages.length && !pending;
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Brand />
        <div>
          <a href="tel:+15550100100" aria-label="Call the office at (555) 010-0100">
            <Phone size={17} />
            <span>(555) 010-0100</span>
          </a>
          {!welcome && (
            <button type="button" disabled={busy} onClick={reset}>
              <SquarePen size={16} />
              New chat
            </button>
          )}
        </div>
      </header>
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
            {messages.map((item, i) => (
              <Reply message={item} key={i} />
            ))}
            {pending ? (
              <>
                <div className={styles.user}>{pending}</div>
                <div className={styles.thinking} role="status">
                  <Mark size={31} /> <span>Tidewell is typing</span>
                  <i />
                  <i />
                  <i />
                </div>
              </>
            ) : null}
            <div hidden={!!pending} data-visit={draft && !pending ? "true" : undefined}>
              {draft &&
                (draft.confirm && !editing ? (
                  <div className={styles.review}>
                    <button
                      disabled={busy}
                      onClick={() => send("Confirm booking", { confirmation: draft.confirm })}
                    >
                      <CalendarCheck2 size={17} /> Confirm booking
                    </button>
                    <button disabled={busy} onClick={() => setEditing(true)}>
                      Edit
                    </button>
                    <button disabled={busy} onClick={() => send("Cancel")}>
                      Cancel
                    </button>
                  </div>
                ) : (
                  <form key={version} className={styles.form} onSubmit={checkVisit}>
                    <strong>
                      <CalendarCheck2 size={19} /> Repair visit
                    </strong>
                    <button type="button" onClick={() => send("Cancel")} disabled={busy}>
                      Cancel
                    </button>
                    <label>
                      Full name
                      <input
                        required
                        autoComplete="name"
                        name="name"
                        defaultValue={draft.name}
                        maxLength={90}
                      />
                    </label>
                    <label>
                      Phone
                      <input
                        required
                        autoComplete="tel"
                        type="tel"
                        name="phone"
                        defaultValue={draft.phone}
                        maxLength={24}
                      />
                    </label>
                    <label className={styles.wide}>
                      Street address and neighbourhood
                      <input
                        name="address"
                        required
                        defaultValue={draft.address}
                        maxLength={150}
                        placeholder="House number, street, neighbourhood"
                      />
                      <small>{areas.join(" · ")}</small>
                    </label>
                    <label>
                      Appliance
                      <select name="appliance" required defaultValue={draft.appliance || ""}>
                        <option value="">Select appliance</option>
                        {appliances.map((a) => (
                          <option key={a}>{a}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Brand
                      <input name="brand" required defaultValue={draft.brand} maxLength={60} />
                    </label>
                    <label className={styles.wide}>
                      What’s wrong?
                      <input name="fault" required minLength={3} maxLength={300} defaultValue={draft.fault} />
                    </label>
                    <label>
                      Date in December 2026
                      <input
                        type="date"
                        name="day"
                        min="2026-12-02"
                        max="2026-12-31"
                        required
                        defaultValue={draft.day}
                      />
                    </label>
                    <label>
                      Visit window
                      <select name="window" required defaultValue={draft.window || ""}>
                        <option value="">Select time</option>
                        {windows.map((w) => (
                          <option key={w}>{w}</option>
                        ))}
                      </select>
                    </label>
                    <button disabled={busy} className={styles.wide}>
                      Check availability <ArrowRight size={17} />
                    </button>
                  </form>
                ))}
            </div>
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
        <form
          className={styles.compose}
          onSubmit={(e) => {
            e.preventDefault();
            void send(text.trim());
          }}
        >
          <textarea
            aria-label="Message"
            placeholder={welcome ? "What can we help you with?" : "Message Tidewell…"}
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
            {!welcome && !draft && (
              <button className={styles.book} type="button" onClick={() => send(bookVisit)} disabled={busy}>
                <CalendarCheck2 size={16} />
                Book a repair
              </button>
            )}
            <button
              type="button"
              aria-label="Ask the office"
              onClick={() => send("Speak to a person")}
              disabled={busy}
            >
              <Headset size={16} />
              <span>Ask the office</span>
            </button>
            {text.length >= 850 && <small>{text.length}/1000</small>}
            <button type="submit" aria-label="Send message" disabled={busy || !text.trim()}>
              <ArrowUp size={21} />
            </button>
          </div>
        </form>
        {welcome && (
          <div className={styles.shortcuts}>
            {shortcuts.map(({ label, message, Icon }) => (
              <button key={label} disabled={busy} onClick={() => send(message)}>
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
        Tidewell AI assistant <span>·</span> Chats are saved for our support team.
      </footer>
    </div>
  );
}
