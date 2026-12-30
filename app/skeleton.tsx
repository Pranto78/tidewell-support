"use client";

import chat from "./chat.module.css";
import list from "./chat-list.module.css";

/** Runs while the HTML is parsed, so the first paint already matches what this browser stored. */
export function InlineScript({ html }: { html: string }) {
  return (
    <script
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

const lines = (...widths: number[]) =>
  widths.map((width, i) => <i key={i} className="ghost" style={{ width: width + "%" }} />);

/** Holds the place of a saved chat while it loads. CSS shows it only when a chat is being reopened. */
export function ChatSkeleton() {
  return (
    <div className={`${chat.panel} ${chat.opening}`} role="status" aria-label="Opening your chat">
      <div className={chat.ghosts}>
        {[
          [38, 92, 74],
          [52, 88, 61],
          [44, 95, 70],
        ].map(([asked, ...answer], i) => (
          <div key={i}>
            <i className="ghost" style={{ width: asked + "%" }} />
            <div>
              <i className="ghost" />
              <div>{lines(22, ...answer)}</div>
            </div>
          </div>
        ))}
      </div>
      <div className={chat.compose}>
        {lines(28)}
        <div>
          <i className="ghost" />
          <i className="ghost" />
        </div>
      </div>
    </div>
  );
}

export function ListSkeleton() {
  return (
    <div className={list.ghosts} role="status" aria-label="Loading your chats">
      {[72, 54, 63].map((width) => (
        <div key={width}>
          <i className="ghost" />
          <span>{lines(width, 40)}</span>
        </div>
      ))}
    </div>
  );
}
