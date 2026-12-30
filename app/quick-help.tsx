"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Draft } from "@/lib/booking";
import type { Message } from "@/lib/agent";
import styles from "./chat.module.css";

const shortcuts = [
  ["Visit prices", "How much is a visit?", "M3 4h9l9 9-8 8-10-10z M8 8h.1"],
  [
    "Service areas",
    "Do you cover my area?",
    "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1116 0 M15 10a3 3 0 11-6 0 3 3 0 016 0",
  ],
  ["Order status", "Check my order status", "M12 3l9 5v9l-9 5-9-5V8z M3 8l9 5 9-5 M12 13v9 M8 5l9 5"],
  ["Book a repair", "Book a repair visit", "M4 6h16v15H4z M4 10h16 M8 3v5 M16 3v5 M9 15h6 M12 12v6"],
];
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
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages, pending]);

  async function send(message: string, extra: Record<string, unknown> = {}) {
    if (busy || !message.trim()) return;
    setBusy(true);
    setError("");
    setPending(message);
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, ...extra }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || "Please check your details and try again.");
        return;
      }
      setMessages((prev) => [
        ...prev,
        { role: "user", body: data.message },
        { role: "assistant", body: data.reply, source: data.source },
      ]);
      setDraft(data.draft);
      setEditing(false);
      setText("");
      setVersion((n) => n + 1);
    } catch {
      setError("Connection interrupted. Refresh to check your last request before retrying.");
    } finally {
      setPending("");
      setBusy(false);
    }
  }

  async function reset() {
    setBusy(true);
    try {
      const response = await fetch("/api/chat", { method: "DELETE" });
      if (!response.ok) throw Error();
      setMessages([]);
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
    <section className={styles.panel} aria-label="Tidewell customer chat">
      <div className={styles.top}>
        <span>
          <i /> Tidewell assistant
        </span>
        <button disabled={busy} onClick={reset}>
          ＋ New chat
        </button>
      </div>
      <div ref={log} className={styles.log} role="log" aria-live="polite">
        {welcome && (
          <div className={styles.welcome}>
            <p className="eyebrow">Appliance repair · Harlow Bay</p>
            <h1>How can we help?</h1>
            <p>Ask a question or choose a service to get started.</p>
            <div className={styles.shortcuts}>
              {shortcuts.map(([label, message, path]) => (
                <button key={label} disabled={busy} onClick={() => send(message)}>
                  <svg
                    width="23"
                    height="23"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    aria-hidden
                  >
                    <path d={path} />
                  </svg>
                  {label}
                  <span aria-hidden>↗</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((item, i) => (
          <div className={item.role === "user" ? styles.user : styles.bot} key={i}>
            {item.body}
            {item.source && (
              <small>{item.source.split("/").pop()?.replace(".md", "").replaceAll("-", " ")}</small>
            )}
          </div>
        ))}
        {pending && (
          <>
            <div className={styles.user}>{pending}</div>
            <div className={styles.bot}>Checking…</div>
          </>
        )}
      </div>
      {draft &&
        (draft.confirm && !editing ? (
          <div className={styles.review}>
            <button
              disabled={busy}
              onClick={() => send("Confirm booking", { confirmation: draft.confirm })}
            >
              Confirm booking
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
            <strong>Repair visit</strong>
            <button type="button" onClick={() => send("Cancel")} disabled={busy}>
              Cancel
            </button>
            <label>
              Full name
              <input required autoComplete="name" name="name" defaultValue={draft.name} maxLength={90} />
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
              Date in December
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
              Check availability
            </button>
          </form>
        ))}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <form
        className={styles.compose}
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <input
          aria-label="Message"
          placeholder="Ask Tidewell a question…"
          maxLength={1000}
          value={text}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
        />
        <button aria-label="Send message" disabled={busy || !text.trim()}>
          ↑
        </button>
      </form>
      <div className={styles.bottom}>
        <span>AI support · 1 Dec 2026</span>
        <button disabled={busy} onClick={() => send("Speak to a person")}>
          Ask the office
        </button>
      </div>
    </section>
  );
}
