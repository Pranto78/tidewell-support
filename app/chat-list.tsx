import { useSyncExternalStore } from "react";
import { CalendarCheck2, Headset, MessageCircle, PanelLeftClose, SquarePen, Trash2 } from "lucide-react";
import type { ChatSummary } from "@/lib/chats";
import { ListSkeleton } from "./skeleton";
import styles from "./chat-list.module.css";

const when = (value: string) =>
  new Date(value).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

export const foldKey = "tidewell-chat-list-folded";
const watchers = new Set<() => void>();
function watch(update: () => void) {
  watchers.add(update);
  return () => void watchers.delete(update);
}

/** Whether the desktop list is folded away. The browser remembers the choice. */
export function useFolded() {
  return useSyncExternalStore(
    watch,
    () => localStorage.getItem(foldKey) === "yes",
    () => false,
  );
}
export function setFolded(folded: boolean) {
  localStorage.setItem(foldKey, folded ? "yes" : "no");
  watchers.forEach((update) => update());
}

/** This browser's saved chats. A dot marks a new reply from the office. */
export default function ChatList({
  chats,
  current,
  shown,
  loading,
  busy,
  onOpen,
  onNew,
  onRemove,
  onClose,
}: {
  chats: ChatSummary[];
  current?: string;
  shown: boolean;
  loading: boolean;
  busy: boolean;
  onOpen: (id: string) => void;
  onNew: () => void;
  onRemove: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <>
      {shown && <div className={styles.shade} onClick={onClose} />}
      <aside id="chat-list" className={styles.list} data-shown={shown} aria-label="Your chats">
        <div className={styles.head}>
          <h2>Your chats</h2>
          <button
            type="button"
            className={styles.close}
            onClick={onClose}
            title="Hide chats"
            aria-label="Hide chats"
          >
            <PanelLeftClose size={19} />
          </button>
        </div>
        <button type="button" className={styles.start} onClick={onNew} disabled={busy}>
          <SquarePen size={16} /> Start a new chat
        </button>
        {loading && <ListSkeleton />}
        {!loading && !chats.length && <p>Your chats will be saved here, in this browser only.</p>}
        <ul>
          {chats.map(({ id, title, updated, booked, office, unread }) => {
            const Icon = booked ? CalendarCheck2 : office ? Headset : MessageCircle;
            return (
              <li key={id} data-unread={unread > 0}>
                <button
                  type="button"
                  className={styles.open}
                  onClick={() => onOpen(id)}
                  disabled={busy}
                  aria-current={id === current ? "true" : undefined}
                >
                  <Icon size={17} />
                  <span>
                    <b>{title}</b>
                    <small>{unread ? "New reply from the office" : when(updated)}</small>
                  </span>
                  {unread > 0 && (
                    <i aria-label={unread + (unread === 1 ? " new reply" : " new replies")}>{unread}</i>
                  )}
                </button>
                <button
                  type="button"
                  className={styles.remove}
                  onClick={() => onRemove(id)}
                  disabled={busy}
                  title="Remove from this browser"
                  aria-label={"Remove chat: " + title}
                >
                  <Trash2 size={15} />
                </button>
              </li>
            );
          })}
        </ul>
      </aside>
    </>
  );
}
