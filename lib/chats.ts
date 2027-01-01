import { createHash, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { hiddenOrder, privateInput } from "./lookup";
import { withApplianceChoices } from "./choices";
import type { Draft } from "./visit-rules";

export type Message = {
  role: "assistant" | "user" | "staff";
  body: string;
  source?: string;
  showsVisit?: boolean;
};
export type ChatSummary = {
  id: string;
  title: string;
  updated: string;
  booked: boolean;
  office: boolean;
  unread: number;
};
export type OpenChat = { id: string; messages: Message[]; draft?: Draft; booked: boolean; staff: boolean };

/** Each browser holds a random token in a private cookie. Only its hash is stored, and it owns the chats. */
export const browserHash = (token: string) => createHash("sha256").update(token).digest("hex");
export const chatTitle = (body: string) =>
  body.startsWith("Check this visit") ? "Repair visit" : privateInput(body);

export async function listChats(pool: Pool, token: string) {
  const { rows } = await pool.query<ChatSummary>(
    `SELECT c.id, left(first.body,80) AS title, c.updated_at AS updated,
      EXISTS(SELECT 1 FROM visits v WHERE v.chat=c.id AND v.cancelled_at IS NULL) AS booked,
      EXISTS(SELECT 1 FROM handoffs h WHERE h.chat=c.id) AS office,
      (SELECT count(*)::int FROM messages m WHERE m.chat=c.id AND m.role='staff' AND m.id>c.last_seen) AS unread
    FROM conversations c
    JOIN LATERAL (SELECT body FROM messages WHERE chat=c.id AND role='user' ORDER BY id LIMIT 1) first ON true
    WHERE c.guest_hash=$1 ORDER BY c.updated_at DESC LIMIT 50`,
    [browserHash(token)],
  );
  return rows.map((row) => ({
    ...row,
    title: chatTitle(row.title),
  }));
}

/** Opens one of this browser's chats and marks its staff replies as read. */
export async function openChat(pool: Pool, token: string, id: string): Promise<OpenChat | undefined> {
  const {
    rows: [chat],
  } = await pool.query(
    "SELECT id,state, EXISTS(SELECT 1 FROM visits WHERE chat=$1 AND cancelled_at IS NULL) AS booked FROM conversations WHERE id=$1 AND guest_hash=$2",
    [id, browserHash(token)],
  );
  if (!chat) return;
  const { rows } = await pool.query("SELECT id,role,body,source FROM messages WHERE chat=$1 ORDER BY id", [
    id,
  ]);
  await pool.query("UPDATE conversations SET last_seen=$2 WHERE id=$1 AND last_seen<$2", [
    id,
    rows.at(-1)?.id ?? 0,
  ]);
  const { draft, draftMessageId } = chat.state;
  // Older chats predate the saved message ID. Recover their last booking prompt when possible.
  const visitIndex = !draft
    ? -1
    : draftMessageId
      ? rows.findIndex((row) => String(row.id) === draftMessageId)
      : rows.findLastIndex(
          ({ role, body }) =>
            role === "assistant" && (draft.confirm ? /Please confirm this visit/i : /form below/i).test(body),
        );
  return {
    id,
    messages: rows.map(({ role, body, source }, index) => {
      if (role === "user")
        body = body.startsWith("Check this visit") ? "Check my visit details" : privateInput(body);
      if (role === "assistant") {
        if (source === "Verified order" || /Order ID · TW-|Which order would you like to check/i.test(body))
          body = hiddenOrder;
        if (/Please confirm this visit/i.test(body) && (index !== visitIndex || !draft?.confirm))
          body = "Visit details reviewed.";
        body = withApplianceChoices(body);
      }
      return { role, body, source, showsVisit: index === visitIndex };
    }),
    draft,
    booked: chat.booked,
    staff: !!chat.state.staff,
  };
}

/** Disconnects a chat from this browser. The office keeps its record. */
export async function forgetChat(pool: Pool, token: string, id: string) {
  await pool.query("UPDATE conversations SET guest_hash=$3 WHERE id=$1 AND guest_hash=$2", [
    id,
    browserHash(token),
    randomUUID(),
  ]);
}

/** Sends a staff message to a handed-off chat. The assistant then leaves the conversation to staff. */
export async function replyAsStaff(pool: Pool, chat: string, body: string) {
  const { rowCount } = await pool.query(
    `WITH chat AS (
      UPDATE conversations SET state=state||'{"staff":true,"needsReply":false}', updated_at=now()
      WHERE id=$1 AND EXISTS(SELECT 1 FROM handoffs WHERE chat=$1) RETURNING id
    ), handoff AS (
      UPDATE handoffs SET updated_at=now() FROM chat WHERE handoffs.chat=chat.id
    )
    INSERT INTO messages(chat,role,body) SELECT id,'staff',$2 FROM chat`,
    [chat, body],
  );
  return !!rowCount;
}
