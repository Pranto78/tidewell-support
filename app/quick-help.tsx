"use client";

import { useState } from "react";

export default function QuickHelp({ questions }: { questions: string[] }) {
  const [selected, setSelected] = useState("");
  const [reply, setReply] = useState("");
  const [pending, setPending] = useState(false);

  async function ask(message: string) {
    setSelected(message);
    setPending(true);
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
      });
      if (!response.ok) throw new Error("Question unavailable");
      setReply((await response.json()).reply);
    } catch {
      setReply("We couldn’t load that answer. Please try again or call (555) 010-0100.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-label="Common questions">
      <div className="questions">
        {questions.map((message) => (
          <button key={message} disabled={pending} aria-pressed={selected === message}
            onClick={() => ask(message)}>
            {message}<span aria-hidden="true">→</span>
          </button>
        ))}
      </div>
      <div role="status">
        {selected && <p className="reply">{pending ? "Checking…" : reply}</p>}
      </div>
    </section>
  );
}
