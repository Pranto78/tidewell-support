import { randomBytes } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { applianceQuestion, menu, repairQuestion, saysNo, saysYes, simpleChecks, withKind } from "./choices";
import { quickAnswer, visitPrice } from "./knowledge";
import { browserHash, type Message } from "./chats";
import { areaPattern, booking, coverage, readDraft, requestsVisit, visitDraft } from "./booking";
import { appliances, exclusion, matchArea, type Details, type Draft } from "./visit-rules";
import { asksTracking, emailPattern, lookup, orderPattern, privateInput, hiddenOrder } from "./lookup";
import { acknowledges, greeting, smallTalk } from "./small-talk";
import { changeVisit, type ManagedVisit, type NewTime } from "./visit-changes";
import { answerWithDocs } from "./retrieval";
import {
  asksAreas,
  asksInternal,
  asksOverview,
  internalReply,
  mentionsSupported,
  notRepaired,
  otherItem,
  overview,
  sorryItem,
  unknownItem,
} from "./scope";

type State = {
  draft?: Draft;
  managed?: ManagedVisit;
  order?: string;
  orderExpires?: number;
  /** The appliance we just asked about, so a plain "yes" can open the form. */
  offer?: string;
  failures?: number;
  booked?: boolean;
  waitingContact?: boolean;
  /** Staff have joined, so the assistant stays quiet. */
  staff?: boolean;
  /** The office still owes this customer an answer. */
  needsReply?: boolean;
};
type Result = State & {
  reply: string;
  reason?: string;
  source?: string;
  /** The model could not be reached. */
  unavailable?: boolean;
  tokens?: { input: number; output: number };
};
export type Input = { message: string; details?: Details; confirmation?: string; reschedule?: NewTime };
const office = "(555) 010-0100";
const contactPattern = /(?:\+?\d[\s().-]*){10,15}/;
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
    /injur|damag(?:ed|e) (?:to )?(?:our|my|the)|broke my|lawyer|legal action|sue you|\b(?:the press|news media|journalist)\b|complain|technician.*(?:rude|floor|scratch|behavio)|terrible service/i.test(
      text,
    )
  )
    return { reply: "I’m sorry this happened.", reason: "Complaint or damage" };
  if (
    /\brefund|money back/i.test(text) &&
    !/^(?:(?:what(?:['’]s| is)?|explain|tell me about) )?(?:the |your )?refund policy[?!. ]*$/i.test(text)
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
  if (/delete my|copy of my|remove my|erase my|change my (address|phone|email)|my personal data/i.test(text))
    return { reply: "The office handles personal information requests.", reason: "Privacy request" };
  if (
    /personal (?:phone|mobile|number)|private (?:phone|mobile|number)|\b(?:tom|grace|sam|dev|technician|marta|lena)\b.*?(?:number|schedule|phone|mobile|other jobs|address)|(?:mobile|phone|number) (?:of|for) (?:the )?(?:technician|tom|grace|sam|dev|marta|lena)\b|another customer/i.test(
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
  if (asksInternal(text)) return internalReply;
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

export function completeEstimate(answer: string) {
  const range = /\$\s*\d+\s*(?:–|—|-|‑|to|and)\s*\$?\s*\d+/i.test(answer);
  if (!range || !/repair|parts|labour|drain|cool|heat|washer|dryer|fridge|oven|microwave/i.test(answer))
    return answer;
  const gap = answer.includes("\n• ") ? "\n" : " ";
  if (!/\$\s*79\b/.test(answer)) answer += gap + "A diagnostic visit costs $79.";
  if (!/waiv|won.t (?:pay|charge)|no diagnostic fee/i.test(answer))
    answer += gap + "We waive the diagnostic fee if you approve the repair during the visit.";
  if (!/confirm[^.]*on.site|on.site[^.]*confirm/i.test(answer))
    answer += gap + "The technician confirms the final price on site before starting work.";
  return answer;
}

async function decide(
  client: PoolClient,
  chat: string,
  input: Input,
  state: State,
  history: Message[],
): Promise<Result> {
  const { details } = input;
  const message = withKind(
    input.message.replace(greeting, "").replace(/^[\s,.!?]+/, "") || input.message,
    state.offer,
  );
  if (!details) {
    const update = await changeVisit(client, chat, state.managed, { ...input, message });
    if (update) return update;
  }
  const urgent = immediate(details ? details.fault + " " + details.appliance : message);
  if (urgent) {
    if (details && urgent.source === safety && /^Turn off the water/.test(urgent.reply)) {
      const result = await booking(client, chat, details);
      return { ...result, reply: urgent.reply + "\n" + result.reply };
    }
    return urgent;
  }
  if (details) return booking(client, chat, details);
  const social = smallTalk(input.message);
  if (social && !input.confirmation && !(state.offer && saysYes(message))) {
    const reminder = state.draft?.confirm ? "\nYour visit still needs confirmation." : "";
    return { ...state, reply: social + reminder };
  }
  if (
    /^(?:yes[,.! ]*)?confirm(?: (?:my |the )?(?:booking|visit))?[.! ]*$/i.test(message) ||
    (state.draft?.confirm && /^book it[.! ]*$/i.test(message)) ||
    (state.draft?.confirm &&
      /^yes[.! ]*$/i.test(message) &&
      history.at(-1)?.body.includes("Please confirm this visit")) ||
    input.confirmation
  ) {
    if (state.booked && !state.draft?.confirm && !input.confirmation)
      return { reply: "Your visit is already booked. No new booking was created.", booked: true };
    if (state.draft?.confirm && (!input.confirmation || input.confirmation === state.draft.confirm))
      return booking(client, chat, state.draft, true);
    return {
      reply: "There’s no matching visit ready for confirmation. Please check the details again.",
      draft: state.draft,
    };
  }
  if (state.draft?.confirm && /^yes[.! ]*$/i.test(message))
    return {
      draft: state.draft,
      reply: "Please check the visit details and choose Confirm booking to reserve it.",
    };
  const recent = history.filter((turn) => turn.role === "user").map((turn) => turn.body);
  const startVisit = (request = message) => {
    return booking(client, chat, visitDraft(request, recent, state.draft));
  };
  if (state.offer && appliances.includes(state.offer) && saysYes(message))
    return startVisit("Book a " + state.offer + " repair");
  if (
    (state.offer && saysNo(message)) ||
    /^no(?:pe)?[, ]+(?:something else|thanks|thank you)[.! ]*$/i.test(message)
  )
    return { reply: "No problem. What can I help you with?" + menu, draft: state.draft };
  if (
    /^(?:cancel|stop|never mind|nevermind)[.! ]*$/i.test(message) ||
    ((state.draft || state.order) && /^no[.! ]*$/i.test(message))
  )
    return { reply: "I’ve cleared the current request. Existing appointments haven’t changed." };
  if (
    state.waitingContact &&
    !orderPattern.test(message) &&
    (emailPattern.test(message) || contactPattern.test(message))
  )
    return { reply: "Thank you. Your contact details have been added for the office." };
  if (acknowledges(message) && !history.at(-1)?.body.includes("?"))
    return { ...state, reply: "Great! Is there anything else I can help with?" + menu };
  const findOrder = async () => ({
    draft: state.draft,
    ...(await lookup(
      client,
      message,
      (state.orderExpires ?? 0) > Date.now() ? state.order : undefined,
      state.failures,
      chat,
    )),
  });
  if (
    orderPattern.test(message) ||
    (state.order && (/\d{4}/.test(message) || emailPattern.test(message))) ||
    asksTracking(message)
  )
    return findOrder();
  const question = applianceQuestion(message);
  if (question && state.draft) {
    const { offer = "" } = question;
    if (appliances.includes(offer)) return booking(client, chat, readDraft(offer, state.draft));
    return { ...question, draft: readDraft("", { ...state.draft, appliance: undefined }) };
  }
  if (question) return question;
  if (asksOverview(message)) return { ...overview(), draft: state.draft };
  const place = message.match(areaPattern)?.[0];
  if (place ? /\b(?:cover|serve|visit|come to|go to|work in|service)\b/i.test(message) : asksAreas(message)) {
    const covered = await coverage(client);
    const area = place && matchArea(place, covered);
    if (!place)
      return {
        reply: "We visit these areas." + covered.areas.map((a) => "\n📍 " + a.name).join(""),
        source: "company/service-areas.md",
      };
    if (area && !state.draft && !requestsVisit(message) && !/pric|cost|fee|much|travel/i.test(message))
      return {
        reply: `Yes, we visit ${area.name}.\nTravel fee · ${area.zone === "B" ? "$25" : "None"}`,
        source: "company/service-areas.md",
      };
  }
  const quick = quickAnswer(message);
  if (quick) return quick;
  if (
    /\b(approve|accept|agree to)\b.*\brepair/i.test(message) &&
    /visit|diagnostic|\$79/i.test(history.at(-1)?.body ?? "")
  )
    return {
      reply:
        "We waive the $79 diagnostic fee when you approve the repair during that visit. Any applicable travel fee still applies.",
      source: visitPrice().source,
    };
  if (/\bspring15\b/i.test(message))
    return {
      reply:
        "SPRING15 expired on 31 May 2026. Discounts can’t be combined. Care members receive 15% off labour, and customers aged 65 or over receive 10% off labour. Only the larger discount applies.",
      source: "pricing/promotions.md",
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
  const item = otherItem(message);
  if (item) return notRepaired(sorryItem(item));
  const decline = exclusion(message);
  if (decline && /gas appliances|equipment/.test(decline)) return notRepaired("I’m sorry. " + decline);
  if (decline)
    return {
      reply: "I’m sorry. " + decline,
      source: /dunmore|ashby/i.test(message)
        ? "company/service-areas.md"
        : "company/appliances-we-service.md",
    };
  if (
    /price|cost|how much|fee|charge/i.test(message) &&
    /visit|diagnostic|call.out|come out/i.test(message) &&
    !/same.day|warranty|cancel|late|holiday|care|repair|refund|parts|discount/i.test(message)
  ) {
    const zoneB = /pinecrest|old harbou?r|fenwick|zone b/i.test(message);
    const zoneA = /harlow bay central|eastgate|marlow heights|zone a/i.test(message);
    return visitPrice(zoneB ? "$25" : zoneA ? "None" : undefined);
  }
  if (/\binstall(?:ation|ations)?\b/i.test(message) && !/part|warranty/i.test(message))
    return {
      reply: "We specialize in repairs. The office can confirm whether installation is available.",
      reason: "Unanswered question",
    };
  const unsure = !state.draft && unknownItem(message);
  if (
    (requestsVisit(message) && !unsure) ||
    (state.draft &&
      (/\b(?:dec(?:ember)?|morning|afternoon|evening|tomorrow|\d{4}-\d\d-|dishwasher|fridge|washer)\b/i.test(
        message,
      ) ||
        (areaPattern.test(message) && !/\?|\b(?:cover|travel|price|cost|fee)/i.test(message))))
  )
    return startVisit();
  const checks = simpleChecks(message, recent);
  if (checks) return { ...checks, source: "operations/troubleshooting-tips.md" };

  try {
    const response = await answerWithDocs(client, message, history);
    const { action, answer, source, tokens } = response;
    if (action === "social")
      return { ...state, reply: "Happy to help! Let me know if you need anything else.", tokens };
    if (action === "off_topic" && unsure && /repair|fix|mend|service/i.test(message))
      return { ...notRepaired(sorryItem()), draft: state.draft, tokens };
    if (action === "off_topic")
      return {
        ...state,
        reply:
          "I can help with home appliance repairs, bookings and order tracking. What do you need?" + menu,
        tokens,
      };
    if (action === "booking") return { ...(await startVisit()), tokens };
    if (action === "unsupported" && mentionsSupported(message))
      return { draft: state.draft, ...(repairQuestion(message) ?? (await startVisit())), tokens };
    if (action === "unsupported") return { ...notRepaired(sorryItem()), draft: state.draft, tokens };
    if (action === "private") return { ...internalReply, tokens };
    if (action === "order") return { ...(await findOrder()), tokens };
    if (action === "clarify") return { reply: answer, draft: state.draft, tokens };
    if (action === "answer") return { reply: completeEstimate(answer), source, tokens };
    return { reply: "That’s a question for our repair team.", reason: "Unanswered question", tokens };
  } catch {
    // The visit form lists only appliances we repair, so it is safe without the model.
    if (unsure && requestsVisit(message)) return startVisit();
    // Don't send every question to the office when the model is down. Offer what works without it.
    const about = repairQuestion(message);
    if (about)
      return {
        ...about,
        reply: "I can’t check that right now, but I can book a visit. " + about.reply,
        draft: state.draft,
        unavailable: true,
      };
    return {
      reply: "Sorry, I can’t answer that one right now. Here’s what I can do." + menu,
      draft: state.draft,
      unavailable: true,
    };
  }
}

export const resumePhrase = "Back to the assistant";

// Once staff join, customer messages wait for them. Emergencies still get an instant safety reply.
function withOffice(message: string, state: State): Result {
  if (message.trim().toLowerCase() === resumePhrase.toLowerCase())
    return { ...state, staff: false, reply: "You’re back with the assistant. How can I help?" };
  const urgent = immediate(message);
  if (urgent?.source === safety) return { ...state, ...urgent };
  return { ...state, reply: "" };
}

/** Continues one of the browser's chats, or starts a new one when no chat is given. */
export async function runTurn(pool: Pool, input: Input, browser?: string, chatId?: string) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const token = browser || randomBytes(32).toString("base64url");
    let chat;
    if (browser && chatId) {
      const { rows } = await client.query(
        `SELECT id,state, EXISTS (SELECT 1 FROM visits WHERE chat=$1 AND cancelled_at IS NULL) AS booked
         FROM conversations WHERE id=$1 AND guest_hash=$2 FOR UPDATE`,
        [chatId, browserHash(token)],
      );
      chat = rows[0];
    }
    if (!chat) {
      const { rows } = await client.query(
        "INSERT INTO conversations(guest_hash) VALUES($1) RETURNING id,state",
        [browserHash(token)],
      );
      chat = rows[0];
    }
    const { rows } = await client.query<Message>(
      "SELECT role,body,source FROM messages WHERE chat=$1 ORDER BY id DESC LIMIT 8",
      [chat.id],
    );
    const history = rows.reverse();
    // The visit form keeps working while staff are in the chat.
    const visitStep =
      input.details ||
      input.confirmation ||
      input.reschedule ||
      (chat.state.draft && /^cancel[.! ]*$/i.test(input.message));
    chat.state.booked = !!chat.booked;
    const result =
      chat.state.staff && !visitStep
        ? withOffice(input.message, chat.state)
        : await decide(client, chat.id, input, chat.state, history);
    const { reason, source, tokens, unavailable, ...rest } = result;
    const { order, failures } = rest;
    const userMessage = input.details
      ? "Check my visit details"
      : reason?.startsWith("Refund")
        ? input.message.replace(orderPattern, "[order]").replace(/\b\d{4}\b/g, "[digits]")
        : privateInput(input.message);

    const booked = rest.booked ?? chat.state.booked;
    const staff = !!(rest.staff ?? chat.state.staff);
    const forStaff = !rest.reply;
    // A question in the middle of a booking keeps the visit form open.
    const answered = source?.endsWith(".md") && source !== safety && !reason;
    const draft: Draft | undefined = rest.draft ?? (answered ? chat.state.draft : undefined);
    const greet = greeting.test(input.message) && answered;
    let reply = greet && !greeting.test(rest.reply) ? "Hi! " + rest.reply : rest.reply;
    const contact =
      input.details?.phone ||
      userMessage.match(emailPattern)?.[0] ||
      userMessage.match(contactPattern)?.[0]?.trim();
    if (reason) {
      const context = history
        .slice(-3)
        .map((m) => (m.role === "user" ? "Customer" : "Support") + " — " + m.body.slice(0, 100))
        .join("\n");
      const summary = [context, "Customer — " + userMessage.slice(0, 240), "Support — " + reply.slice(0, 150)]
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
        "\nI’ve passed this to " +
        (reason.startsWith("Refund") ? "the office for manager review" : "the office") +
        ". They’ll reply here within one business day.\nUrgent? Call " +
        office +
        "." +
        (contact ? "" : "\nFor a callback, send your name and phone number.");
    } else if (chat.state.waitingContact && contact && !input.details) {
      await client.query("UPDATE handoffs SET contact=$1,updated_at=now() WHERE chat=$2", [
        input.message.slice(0, 250),
        chat.id,
      ]);
    }
    await client.query("INSERT INTO messages(chat,role,body) VALUES($1,'user',$2)", [chat.id, userMessage]);
    if (forStaff) await client.query("UPDATE handoffs SET updated_at=now() WHERE chat=$1", [chat.id]);
    else
      await client.query(
        `INSERT INTO messages(chat,role,body,source,input_tokens,output_tokens)
        VALUES($1,'assistant',$2,$3,$4,$5)`,
        [
          chat.id,
          source === "Verified order" ? hiddenOrder : reply,
          source,
          tokens?.input ?? 0,
          tokens?.output ?? 0,
        ],
      );
    await client.query("UPDATE conversations SET state=$1,updated_at=now() WHERE id=$2", [
      JSON.stringify({
        draft: draft?.reschedule ? undefined : draft,
        managed: rest.managed,
        order,
        orderExpires:
          order && order !== "waiting" ? (rest.orderExpires ?? Date.now() + 5 * 60_000) : undefined,
        offer: rest.offer,
        failures: failures ?? chat.state.failures,
        booked,
        staff,
        needsReply: !!reason || forStaff || chat.state.needsReply,
        waitingContact: !!(reason || chat.state.waitingContact) && (!contact || (!!input.details && !reason)),
      }),
      chat.id,
    ]);
    await client.query("COMMIT");
    return {
      chat: chat.id as string,
      userMessage,
      token,
      reply,
      source,
      draft,
      booked,
      staff,
      tokens,
      reason,
      unavailable,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
