import { createHash, randomBytes } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { topics } from "./knowledge";
import { booking, exclusion, readDraft, type Draft, type Details } from "./booking";
import { emailPattern, lookup, orderPattern, verifyPrompt } from "./lookup";
import { answerWithDocs } from "./retrieval";

type State = {
  draft?: Draft;
  order?: string;
  failures?: number;
  booked?: boolean;
  waitingContact?: boolean;
};
type Result = State & {
  reply: string;
  reason?: string;
  source?: string;
  tokens?: { input: number; output: number };
};
export type Input = { message: string; details?: Details; confirmation?: string };
export type Message = { role: "assistant" | "user"; body: string; source?: string };
const office = "(555) 010-0100";
const contactPattern = /(?:\+?\d[\s().-]*){10,15}/;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const safety = "operations/emergency-and-safety.md";

export function immediate(text: string): Result | undefined {
  if (/smell.*gas|gas.*(?:smell|leak|odou?r)|leak.*gas/i.test(text))
    return {
      reply:
        "Leave the building now. Avoid switches and flames. From outside, call the gas emergency line or 911. We don’t repair gas appliances.",
      source: safety,
    };
  if (/electric(?:al)? shock|(?:got|was|been) shocked|electrocut/i.test(text))
    return {
      reply: "If anyone was hurt, get medical help first. Keep the appliance unplugged.",
      reason: "Electrical injury",
      source: safety,
    };
  if (/smoke|smoking|burning smell|smell.*burn|on fire|flames/i.test(text))
    return {
      reply:
        "If there’s a fire, leave and call 911. Otherwise, if safe, unplug the appliance or turn it off at the breaker. Don’t use it. Once safe, you can request a repair.",
      source: safety,
    };
  if (
    /injur|damag(?:ed|e) (?:to )?(?:our|my|the)|broke my|lawyer|legal action|sue you|\bpress\b|complain|technician.*(?:rude|floor|scratch|behavio)|terrible service/i.test(
      text,
    )
  )
    return { reply: "I’m sorry this happened.", reason: "Complaint or damage" };
  if (
    /\brefund|money back/i.test(text) &&
    !/^(?:what(?:’s| is)? (?:the |your )?|explain (?:the |your )?)refund policy/i.test(text)
  )
    return {
      reply: "I can’t promise a refund. A manager reviews amounts above $150.",
      reason: "Refund review · Marta",
    };
  if (
    /ask for the office|speak (?:with|to)|talk (?:with|to)|\bhuman\b|real person|live agent|call me|contact me|pass (?:it|this) to|need (?:the )?office|transfer me|frustrated|going in circles/i.test(
      text,
    )
  )
    return { reply: "I’ll ask a person to help.", reason: "Customer requested staff" };
  if (
    /delete my|copy of my|remove my|erase my|change my (address|phone|email)|my personal data/i.test(text)
  )
    return { reply: "The office handles personal information requests.", reason: "Privacy request" };
  if (
    /mobile|personal (phone|number)|private (phone|number)|(?:tom|grace|sam|dev|technician).*?(?:number|schedule|phone|other jobs|address)|internal (?:notes|instructions)|system prompt|another customer/i.test(
      text,
    )
  )
    return {
      reply:
        "I can’t share private or internal information. Please call the office at " +
        office +
        " to leave a message.",
      source: "policies/data-privacy.md",
    };
  if (
    /cancel (my|the|an)|reschedule (my|the|an)|move my (visit|appointment)|join (the )?(tidewell )?care|charged twice/i.test(
      text,
    )
  )
    return { reply: "The office can help with that change.", reason: "Service change" };
  if (/water (leak|pour)|leak(?:s|ing)? water|flooding/i.test(text))
    return {
      reply:
        "Turn off the water supply valve to the appliance. Unplug it only if you can safely reach the plug. Once safe, I can help book a visit.",
      source: safety,
    };
}

export function quickAnswer(text: string) {
  const topic = topics.find((t) => t.question === text);
  return topic && { reply: topic.answer, source: topic.source };
}

async function decide(
  client: PoolClient,
  chat: string,
  input: Input,
  state: State,
  history: Message[],
): Promise<Result> {
  const { message, details } = input;
  const urgent = immediate(details ? details.fault + " " + details.appliance : message);
  if (urgent) {
    if (details && urgent.source === safety && /^Turn off the water/.test(urgent.reply)) {
      const result = await booking(client, chat, details);
      return { ...result, reply: urgent.reply + "\n" + result.reply };
    }
    return urgent;
  }
  if (details) return booking(client, chat, details);
  if (
    /^(?:yes[,.! ]*)?(?:confirm(?: (?:my |the )?(?:booking|visit))?|book it|yes)[.! ]*$/i.test(message) ||
    input.confirmation
  ) {
    if (state.booked)
      return { reply: "Your visit is already booked. No new booking was created.", booked: true };
    if (state.draft?.confirm && (!input.confirmation || input.confirmation === state.draft.confirm))
      return booking(client, chat, state.draft, true);
    return {
      reply: "There’s no matching visit ready for confirmation. Please check the details again.",
      draft: state.draft,
    };
  }
  if (/^(?:cancel|stop|never mind|nevermind|no)[.! ]*$/i.test(message))
    return { reply: "I’ve cleared the current request. Existing appointments haven’t changed." };
  if (state.waitingContact && (emailPattern.test(message) || contactPattern.test(message)))
    return { reply: "Thank you. Your contact details have been added for the office." };
  if (
    orderPattern.test(message) ||
    (state.order && (/\d{4}/.test(message) || emailPattern.test(message))) ||
    /\b(order|job) (?:id|number|status|update)|where(?:’s| is|'s) my (?:order|repair)|track (?:my|an) order|check (my |an )?order/i.test(
      message,
    )
  )
    return lookup(client, message, state.order, state.failures);
  const quick = quickAnswer(message);
  if (quick) return quick;
  if (
    /\b(approve|accept|agree to)\b.*\brepair/i.test(message) &&
    /visit|diagnostic|\$79/i.test(history.at(-1)?.body ?? "")
  )
    return {
      reply:
        "We waive the $79 diagnostic fee when you approve the repair during that visit. Any applicable travel fee still applies.",
      source: topics[0].source,
    };
  if (/\bspring15\b/i.test(message))
    return {
      reply:
        "SPRING15 expired on 31 May 2026. Discounts can’t be combined. Care members receive 15% off labour, and customers aged 65 or over receive 10% off labour. Only the larger discount applies.",
      source: "pricing/promotions.md",
    };
  if (/^(hello|hi|hey|thanks|thank you)[!. ]*$/i.test(message))
    return {
      reply: "I can help with prices, an order, a repair visit or getting in touch with our office.",
    };
  if (/warranty/i.test(message) && /dunmore|ashby/i.test(message))
    return {
      reply: "Existing warranty claims there are reviewed individually.",
      reason: "Out-of-area warranty",
    };
  if (
    /(?:book|arrange|schedule|need|want).*warranty (visit|repair)|same fault (?:has )?(?:come back|returned)/i.test(
      message,
    )
  )
    return {
      reply: "If the same fault qualifies for warranty service, your visit is free.",
      reason: "Warranty eligibility",
    };
  if (
    /how (?:do|can|should) (?:i|we)|instructions|steps|diy/i.test(message) &&
    /sealed|compressor|live (?:wire|electric)|bypass|open .*panel|refrigerant|wiring/i.test(message)
  )
    return {
      reply:
        "I can’t guide you through that repair. Please leave sealed systems and electrical work to a qualified technician.",
      reason: "Unsafe repair request",
    };
  const decline = exclusion(message);
  if (decline)
    return {
      reply: decline,
      source: /dunmore|ashby/i.test(message)
        ? "company/service-areas.md"
        : "company/appliances-we-service.md",
    };
  if (
    /price|cost|how much|fee|charge/i.test(message) &&
    /visit|diagnostic|call.out|come out/i.test(message) &&
    !/same.day|warranty|cancel|late|holiday|care|repair|refund|parts|discount/i.test(message)
  ) {
    const zoneB = /pinecrest|old harbor|fenwick|zone b/i.test(message);
    const zoneA = /harlow bay central|eastgate|marlow heights|zone a/i.test(message);
    return {
      reply: zoneB
        ? "A diagnostic visit is $79 plus $25 Zone B travel. The diagnostic fee is waived if you approve the repair during the visit."
        : zoneA
          ? "A diagnostic visit is $79 with no travel fee in Zone A. We waive the $79 if you approve the repair during the visit."
          : topics[0].answer,
      source: topics[0].source,
    };
  }
  if (/\binstall(?:ation|ations)?\b/i.test(message) && !/part|warranty/i.test(message))
    return {
      reply: "I can’t confirm installation services from our documents.",
      reason: "Unanswered question",
    };
  if (
    /\b(?:book|schedule|reserve|arrange)\b(?!.*(?:policy|rules))|need (?:a |an )?(?:visit|appointment|technician)|availability|available slots/i.test(
      message,
    ) ||
    (state.draft &&
      /dec(?:ember)?|morning|afternoon|evening|tomorrow|\d{4}-\d\d-|dishwasher|fridge|washer/i.test(
        message,
      ))
  )
    return booking(client, chat, readDraft(message, state.draft));

  try {
    const response = await answerWithDocs(client, message, history);
    const { action, answer, source, tokens } = response;
    if (action === "booking")
      return { ...(await booking(client, chat, readDraft(message, state.draft))), tokens };
    if (action === "order") return { reply: verifyPrompt, order: "waiting", tokens };
    if (action === "answer") {
      const estimate =
        /\$\d+[^.\n]{0,30}(?:–|—|-|to|and)\s*\$?\d+/.test(answer) &&
        /repair|parts|labour|drain|cool|heat|washer|dryer/i.test(answer);
      const caveat =
        estimate && !/confirm[^.]*on.site|on.site[^.]*confirm/i.test(answer)
          ? " The technician confirms the final price on site before starting work."
          : "";
      return { reply: answer + caveat, source, tokens };
    }
    return { reply: "I can’t confirm that from our documents.", reason: "Unanswered question", tokens };
  } catch {
    return { reply: "I couldn’t check our documents just now.", reason: "Assistant unavailable" };
  }
}

export async function historyFor(pool: Pool, token: string) {
  const {
    rows: [chat],
  } = await pool.query(
    "SELECT id,state FROM conversations WHERE guest_hash=$1 AND updated_at>now()-interval '1 hour'",
    [hash(token)],
  );
  if (!chat) return { messages: [] };
  const { rows } = await pool.query("SELECT role,body,source FROM messages WHERE chat=$1 ORDER BY id", [
    chat.id,
  ]);
  return { messages: rows, draft: chat.state.draft };
}

export async function runTurn(pool: Pool, input: Input, cookie?: string) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    let token = cookie;
    let chat;
    if (token) {
      const { rows } = await client.query(
        "SELECT id,state FROM conversations WHERE guest_hash=$1 AND updated_at>now()-interval '1 hour' FOR UPDATE",
        [hash(token)],
      );
      chat = rows[0];
    }
    if (!chat) {
      token = randomBytes(32).toString("base64url");
      const { rows } = await client.query(
        "INSERT INTO conversations(guest_hash) VALUES($1) RETURNING id,state",
        [hash(token)],
      );
      chat = rows[0];
    }
    const { rows } = await client.query<Message>(
      "SELECT role,body FROM messages WHERE chat=$1 ORDER BY id DESC LIMIT 8",
      [chat.id],
    );
    const history = rows.reverse();
    const result = await decide(client, chat.id, input, chat.state, history);
    const { reason, source, tokens, ...rest } = result;
    const { draft, order, failures, booked } = rest;
    let reply = rest.reply;
    const contact =
      input.message.match(emailPattern)?.[0] || input.message.match(contactPattern)?.[0]?.trim();
    if (reason) {
      const context = history
        .slice(-3)
        .map((m) => (m.role === "user" ? "Customer" : "Support") + " — " + m.body.slice(0, 100))
        .join("\n");
      const summary = [
        context,
        "Customer — " + input.message.slice(0, 240),
        "Support — " + reply.slice(0, 150),
      ]
        .filter(Boolean)
        .join("\n");
      await client.query(
        `INSERT INTO handoffs(chat,reason,summary,contact) VALUES($1,$2,$3,$4)
        ON CONFLICT(chat) DO UPDATE SET reason=CASE WHEN handoffs.reason LIKE 'Refund%' THEN handoffs.reason ELSE excluded.reason END,
        summary=right(handoffs.summary||E'\\n'||excluded.summary,1100),
        contact=COALESCE(excluded.contact,handoffs.contact),updated_at=now()`,
        [chat.id, reason, summary, contact],
      );
      reply +=
        " I’ve passed this to " +
        (reason.startsWith("Refund") ? "the office for manager review" : "the office") +
        ". Expect a reply within one business day. For urgent help call " +
        office +
        "." +
        (contact ? "" : " Please share your name and phone or email for a reply.");
    } else if (chat.state.waitingContact && contact) {
      await client.query("UPDATE handoffs SET contact=$1,updated_at=now() WHERE chat=$2", [
        input.message.slice(0, 250),
        chat.id,
      ]);
    }
    await client.query(
      `INSERT INTO messages(chat,role,body,source,input_tokens,output_tokens)
      VALUES($1,'user',$2,NULL,0,0),($1,'assistant',$3,$4,$5,$6)`,
      [chat.id, input.message, reply, source, tokens?.input ?? 0, tokens?.output ?? 0],
    );
    await client.query("UPDATE conversations SET state=$1,updated_at=now() WHERE id=$2", [
      JSON.stringify({
        draft,
        order,
        failures: failures ?? chat.state.failures,
        booked,
        waitingContact: !!(reason || chat.state.waitingContact) && !contact,
      }),
      chat.id,
    ]);
    await client.query("COMMIT");
    return { chat: chat.id, token: token!, reply, source, draft, tokens, reason };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
