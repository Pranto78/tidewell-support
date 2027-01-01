import { randomBytes } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  applianceQuestion,
  buttons,
  menu,
  repairQuestion,
  saysNo,
  saysYes,
  simpleChecks,
  withApplianceChoices,
  withKind,
} from "./choices";
import { quickAnswer, visitPrice } from "./knowledge";
import { browserHash, chatTitle, type Message } from "./chats";
import { areaPattern, booking, coverage, readDraft, requestsVisit, visitDraft } from "./booking";
import { appliances, exclusion, matchArea, type Details, type Draft } from "./visit-rules";
import { asksTracking, emailPattern, lookup, orderPattern, privateInput, hiddenOrder } from "./lookup";
import { acknowledges, greeting, isSmallTalk } from "./small-talk";
import { asksToCancel, changeVisit, type ManagedVisit, type NewTime } from "./visit-changes";
import { answerWithDocs } from "./retrieval";
import {
  asksAreas,
  asksInternal,
  asksOverview,
  hasRepairIntent,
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
  pendingCancellation?: boolean;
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
  tokens?: { input: number; output: number; calls: number };
};
export type Input = { message: string; details?: Details; confirmation?: string; reschedule?: NewTime };
const office = "(555) 010-0100";
const contactPattern = /(?:\+?\d[\s().-]*){10,15}/;
const safety = "operations/emergency-and-safety.md";

// A request for money back takes priority over the amount, order ID or appliance in the message.
function wantsRefund(text: string, previous?: string) {
  if (quickAnswer(text)?.source === "policies/refund-policy.md") return false;
  if (
    /\b(?:refund\w*|reimburs\w*|pay me back|money back|chargeback|charged twice|double[- ]charged)\b/i.test(
      text,
    )
  )
    return true;
  const payment = /\$\s*\d|\b(?:dollars?|bucks|money|paid|payments?|charged?|fees?|deposit|cash|funds?)\b/i;
  if (payment.test(text) && /\b(?:reverse|reversal|repay|credit me|credit my card)\b/i.test(text))
    return true;
  if (
    /\breturn (?:me )?(?:(?:my|the|that|our) )?(?:\$\s*\d|\d+ (?:dollars|bucks)|money|funds|payment|deposit|what I paid)/i.test(
      text,
    )
  )
    return true;
  if (
    /(?:\$\s*\d+(?:\.\d\d?)?|\b(?:dollars?|bucks|payment|fees?|deposit|cash|funds|I paid)) (?:right )?back\b|back (?:on|to|onto) my (?:card|account)\b|\b(?:get|want|give me|have) (?:my )?\d+ back\b/i.test(
      text,
    )
  )
    return true;
  return (
    (payment.test(text) || payment.test(previous ?? "")) &&
    /\b(?:get|have|want|give me) (?:it|that) back\b/i.test(text)
  );
}

const refundReview = {
  reply: "The office will check your payment and eligibility. A manager reviews amounts above $150.",
  reason: "Refund review · Marta",
};

const electricalInjury = {
  reply:
    "That could be an electric shock. Please seek medical help now, even if it felt mild. " +
    "If anyone is in immediate danger, call 911.\n" +
    "Don’t touch or use the appliance again. If it’s already unplugged, leave it unplugged.",
  reason: "Electrical injury",
  source: safety,
};

const conductComplaint = {
  reply: "I’m sorry this happened during your visit. You deserve to feel safe and respected in your home.",
  reason: "Complaint about technician conduct",
  source: "policies/complaints-and-escalation.md",
};

// A customer may describe the sensation without knowing what caused it.
function reportsShock(text: string) {
  if (/\b(?:electric(?:al)?[- ](?:shock|tingl|jolt)|electrocut|zapped\b)/i.test(text)) return true;
  const sensation =
    /\b(?:shocks?(?! absorbers?)|shocked|shocking|zaps?|zapping|jolts?|tingl(?:e[sd]?|ing|y)|pins and needles)\b/i;
  if (!sensation.test(text)) return false;
  const contact = /\b(?:touch\w*|grab\w*|plug\w*|handle|door|metal|socket|electricity|hands?|fingers?)\b/i;
  if (contact.test(text)) return true;
  // A surprising price isn't an electrical incident.
  if (/\b(?:price|bill|quote|cost|fee|invoice|estimate)\b/i.test(text) && !/\b(?:zap|tingl)/i.test(text))
    return false;
  const experience =
    /\b(?:got|felt|gave me|gave us|getting|feel|was shocked|been shocked|(?:shock\w*|zap\w*) (?:me|us|my|our))\b/i;
  return experience.test(text) || mentionsSupported(text);
}

export function immediate(text: string, previous?: string): Result | undefined {
  const urgent = emergency(text);
  if (wantsRefund(text, previous)) return urgent ? { ...urgent, reason: refundReview.reason } : refundReview;
  if (urgent) return { ...urgent, reason: urgent.reason ?? escalation(text)?.reason };
  return escalation(text);
}

function emergency(text: string): Result | undefined {
  if (/smell.*gas|gas.*(?:smell|leak|odou?r)|leak.*gas/i.test(text))
    return {
      reply:
        "Leave the building now. Avoid switches and flames. From outside, call the gas emergency line or 911. We don’t repair gas appliances.",
      source: safety,
    };
  if (reportsShock(text)) return electricalInjury;
  if (/smoke|smoking|burning smell|smell.*burn|on fire|flames/i.test(text))
    return {
      reply:
        "If there’s a fire, leave and call 911. Otherwise, if safe, unplug the appliance or turn it off at the breaker. Don’t use it. Once safe, you can request a repair.",
      source: safety,
    };
  if (/water (leak|pour)|leak(?:s|ing)? water|flooding/i.test(text))
    return {
      reply:
        "Turn off the water supply valve to the appliance. Unplug it only if you can safely reach the plug. Once safe, I can help book a visit.",
      source: safety,
    };
}

function escalation(text: string): Result | undefined {
  if (
    /\b(?:technicians?|techs?|engineers?|repairm[ae]n|repair (?:guy|person)|installer|worker|staff)\b/i.test(
      text,
    ) &&
    /\b(?:drunk|intoxicated|drinking|under the influence|rude|aggressive|abusive|unprofessional|inappropriate|disrespectful|behaviou?r|misconduct|shout\w*|yell\w*|scream\w*|insult\w*|swore|swearing|threaten\w*|harass\w*)\b/i.test(
      text,
    )
  )
    return /\b(?:drunk|intoxicated|under the influence|aggressive|threaten\w*|harass\w*)\b/i.test(text)
      ? { ...conductComplaint, reply: conductComplaint.reply + " If you’re in immediate danger, call 911." }
      : conductComplaint;
  if (
    /injur|damag(?:ed|e) (?:to )?(?:our|my|the)|broke my|lawyer|legal action|sue you|\b(?:the press|news media|journalist)\b|complain|technician.*(?:floor|scratch)|terrible service/i.test(
      text,
    )
  )
    return { reply: "I’m sorry this happened.", reason: "Complaint or damage" };
  if (
    /ask for the office|speak (?:with|to)|talk (?:with|to)|\bhuman\b|real person|live agent|call me|contact me|pass (?:it|this) to|need (?:the )?office|transfer me|frustrated|going in circles/i.test(
      text,
    )
  )
    return { reply: "I’ll ask a person to help.", reason: "Customer requested staff" };
  if (/delete my|copy of my|remove my|erase my|change my (address|phone|email)|my personal data/i.test(text))
    return { reply: "The office handles personal information requests.", reason: "Privacy request" };
  if (/\b(?:send|resend|email|need|lost|missing|copy of)\b.*\b(?:receipt|invoice)\b/i.test(text))
    return { reply: "The office can help you get a copy.", reason: "Invoice request" };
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
    /reschedule (my|the|an)|move my (visit|appointment)|(?:join|cancel) (?:my |the )?(?:tidewell )?care/i.test(
      text,
    )
  )
    return { reply: "The office can help with that change.", reason: "Service change" };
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
  const recent = history.filter((turn) => turn.role === "user").map((turn) => turn.body);
  const urgent = immediate(details ? details.fault + " " + details.appliance : message, recent.at(-1));
  if (urgent) {
    if (details && !urgent.reason && urgent.source === safety && /^Turn off the water/.test(urgent.reply)) {
      const result = await booking(client, chat, details);
      return { ...result, reply: urgent.reply + "\n" + result.reply };
    }
    return urgent;
  }
  if (details) return booking(client, chat, details);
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
  // An ordinary "no power" reply would suggest trying another socket after a shock.
  if (
    history.some((turn) => turn.source === safety && /electric shock/i.test(turn.body)) &&
    /\b(?:power|plug\w*|turn on|switch on|touch\w*|(?:try|reset|test|use|start) (?:it|again)|is (?:it|that) safe|keep using|fix it myself)\b/i.test(
      message,
    )
  )
    return { reply: electricalInjury.reply, source: safety };
  const pending = (state.orderExpires ?? 0) > Date.now() ? state.order : undefined;
  const findOrder = async (cancelling = false): Promise<Result> => {
    // An explicit ID always needs its own proof, even if a different visit was verified earlier.
    let managed = cancelling && !orderPattern.test(message) ? state.managed : undefined;
    if (!managed || managed.expires <= Date.now()) {
      const found = await lookup(client, message, pending, state.failures, chat, cancelling);
      if (!cancelling || !found.managed)
        return { draft: state.draft, ...found, pendingCancellation: cancelling && !!found.order };
      managed = found.managed;
    }
    const review = await changeVisit(client, chat, managed, { reviewCancellation: true });
    if (!review) throw new Error("Missing cancellation review");
    return { ...review, source: "Verified order", failures: 0 };
  };
  if (asksToCancel(message)) return findOrder(true);
  if (orderPattern.test(message) || (state.order && (/\d{4}/.test(message) || emailPattern.test(message))))
    return findOrder(
      !!pending && state.pendingCancellation && !/\b(?:track|status|another order)\b/i.test(message),
    );
  if (asksTracking(message)) return findOrder();
  const question = applianceQuestion(message);
  if (question && state.draft) {
    const { offer = "" } = question;
    if (appliances.includes(offer)) return booking(client, chat, readDraft(offer, state.draft));
    return { ...question, draft: readDraft("", { ...state.draft, appliance: undefined }) };
  }
  if (question) return question;
  const place = message.match(areaPattern)?.[0];
  const areaOnly =
    place &&
    /^(?:(?:and|what about|how about|in|and in|what about in) )?[?!. ]*$/i.test(
      message.replace(areaPattern, ""),
    );
  if (
    place
      ? areaOnly || /\b(?:cover|serve|visit|come to|go to|work in|service)\b/i.test(message)
      : asksAreas(message)
  ) {
    const covered = await coverage(client);
    const area = place && matchArea(place, covered);
    if (!place)
      return {
        reply: "We visit these areas." + covered.areas.map((a) => "\n📍 " + a.name).join(""),
        source: "company/service-areas.md",
      };
    if (area && areaOnly && history.at(-1)?.source === visitPrice().source)
      return visitPrice(area.zone === "B" ? "$25" : "None");
    if (
      area &&
      !state.draft &&
      !requestsVisit(message) &&
      !/pric|cost|fee|much|travel|warranty/i.test(message)
    )
      return {
        reply: `Yes, we visit ${area.name}.\nTravel fee · ${area.zone === "B" ? "$25" : "None"}`,
        source: "company/service-areas.md",
      };
  }
  if (
    /^I (?:already )?(?:paid|was charged) \$?\d+(?:\.\d+)?(?: for (?:a |the |my )?(?:repair|visit))?[.! ]*$/i.test(
      message,
    )
  )
    return {
      reply:
        "Would you like me to explain the fees or ask the office to review your payment?" +
        buttons(["Visit prices", "Ask the office"]),
    };
  if (
    /\b(approve|accept|agree to)\b.*\brepair/i.test(message) &&
    /visit|diagnostic|\$79/i.test(history.at(-1)?.body ?? "")
  )
    return {
      reply:
        "We waive the $79 diagnostic fee when you approve the repair during that visit. Any applicable travel fee still applies.",
      source: visitPrice().source,
    };
  if (
    /warranty/i.test(message) &&
    (/dunmore|ashby/i.test(message) ||
      (!areaPattern.test(message) && /dunmore|ashby/i.test(recent.at(-1) ?? "")))
  )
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
  if (decline && /gas appliances/.test(decline)) return notRepaired("I’m sorry. " + decline);
  if (decline && /equipment/.test(decline)) {
    if (hasRepairIntent(message) || mentionsSupported(message) || requestsVisit(message))
      return notRepaired("I’m sorry. " + decline);
  } else if (decline)
    return {
      reply: "I’m sorry. " + decline,
      source: /dunmore|ashby/i.test(message)
        ? "company/service-areas.md"
        : "company/appliances-we-service.md",
    };
  if (
    /\b(?:exact(?:ly)?|guarantee|precise)\b/i.test(message) &&
    /\b(?:arriv\w*|time|technician|engineer|visit|\d{1,2}:\d\d|\d{1,2}\s*[ap]m)\b/i.test(message)
  )
    return {
      reply:
        "We offer visit windows and can’t guarantee an exact arrival time. Your technician calls about 30 minutes before arriving." +
        buttons(["Book a repair", "Ask the office"]),
      source: "operations/booking-guide.md",
    };
  if (
    /price|cost|how much|fee|charge/i.test(message) &&
    /visit|diagnostic|call.out|come out/i.test(message) &&
    !/same.day|warranty|cancel|late|holiday|care|repair|refund|parts|discount/i.test(message)
  ) {
    const zoneB = /pinecrest|old harbou?r|fenwick|zone b/i.test(message);
    const zoneA = /harlow bay central|eastgate|marlow heights|zone a/i.test(message);
    if (zoneB || zoneA) return { ...state, ...visitPrice(zoneB ? "$25" : "None") };
  }
  if (/\binstall(?:ation|ations)?\b/i.test(message) && !/part|warranty/i.test(message))
    return {
      reply: "We specialize in repairs. The office can confirm whether installation is available.",
      reason: "Unanswered question",
    };
  const unsure = unknownItem(message);
  // A side question can mention the same appliance or time as the draft.
  // Only explicit requests and short form updates should change a booking.
  const questionAboutService =
    /^(?:what|which|when|where|why|how|do you|does|are you|is (?:it|there|the))\b/i.test(message) &&
    !/\b(?:book (?:me|my)|send someone|available slots?)\b/i.test(message);
  const draftUpdate =
    state.draft &&
    !message.includes("?") &&
    (/\b(?:dec(?:ember)?|morning|afternoon|evening|tomorrow|\d{4}-\d\d-|dishwasher|fridge|washer)\b/i.test(
      message,
    ) ||
      (areaPattern.test(message) && !/\b(?:cover|travel|price|cost|fee)/i.test(message)));
  if (!questionAboutService && !unsure && (requestsVisit(message) || draftUpdate)) return startVisit();

  // An acknowledged incident stays in the staff transcript and in the safety
  // checks above. Don't feed it back as a new issue on every subsequent turn.
  const lastIncident = history.findLastIndex(
    (turn) =>
      turn.role === "assistant" && (turn.source === safety || turn.source === conductComplaint.source),
  );
  const context = history.slice(lastIncident + 1);
  const casual = isSmallTalk(input.message) || (acknowledges(message) && !history.at(-1)?.body.includes("?"));
  let response;
  try {
    response = await answerWithDocs(client, casual ? input.message : message, context, casual);
  } catch {
    // Use reviewed answers only during provider outages. Never retry a database
    // operation (booking, verification or handoff) as a model failure.
    const quick = quickAnswer(message);
    if (quick) return { ...state, ...quick };
    if (asksOverview(message)) return { ...state, ...overview() };
    const checks = simpleChecks(message, recent);
    if (checks) return { ...state, ...checks, source: "operations/troubleshooting-tips.md" };
    const about = repairQuestion(message);
    if (about)
      return {
        ...state,
        ...about,
        reply: "I can’t check that right now, but I can help arrange a repair. " + about.reply,
        unavailable: true,
      };
    if (
      !state.draft &&
      !recent.slice(-2).some(mentionsSupported) &&
      /\b(?:broken?|not working|stopped working|won['’]?t work|no power|not cooling|not draining)\b/i.test(
        message,
      )
    )
      return { ...state, reply: "Which appliance is giving you trouble?" };
    return {
      ...state,
      reply:
        "I can’t check that right now. I can still help with a repair visit or an order." +
        (casual ? "" : menu),
      unavailable: true,
    };
  }
  const { action, answer, source, tokens } = response;
  if (action === "electric_shock") return { ...electricalInjury, tokens };
  if (action === "conduct_complaint") return { ...conductComplaint, tokens };
  if (
    action === "appliance_list" ||
    (action === "answer" && asksOverview(message) && mentionsSupported(answer))
  )
    return { ...state, ...overview(answer || undefined), tokens };
  if (action === "social")
    return {
      ...state,
      reply: answer + (state.draft?.confirm ? "\nYour visit still needs confirmation." : ""),
      tokens,
    };
  if (action === "off_topic")
    return {
      ...state,
      reply:
        answer || "I can help with home appliance repairs, bookings and order tracking. What do you need?",
      tokens,
    };
  if (action === "refund") return { ...refundReview, tokens };
  if (action === "booking") {
    if (!questionAboutService && !unsure && (state.draft || requestsVisit(message)))
      return { ...(await startVisit()), tokens };
    return {
      ...state,
      reply:
        "Would you like to check available repair visits?" + buttons(["Book a repair", "No, something else"]),
      tokens,
    };
  }
  if (action === "unsupported" && mentionsSupported(message))
    return { draft: state.draft, ...(repairQuestion(message) ?? (await startVisit())), tokens };
  if (action === "unsupported") return { ...notRepaired(sorryItem()), draft: state.draft, tokens };
  if (action === "private") return { ...internalReply, tokens };
  if (action === "order") return { ...(await findOrder()), tokens };
  if (action === "cancel_visit") return { ...(await findOrder(true)), tokens };
  if (action === "clarify") return { ...state, reply: answer, tokens };
  if (action === "repair_help") {
    const offer = simpleChecks(message, recent)?.offer;
    const options = offer
      ? ["Yes, book a repair", "No, something else"]
      : ["Book a repair", "Ask the office"];
    return { ...state, offer, reply: answer + (state.draft ? "" : buttons(options)), source, tokens };
  }
  if (action === "answer")
    return { ...state, reply: withApplianceChoices(completeEstimate(answer)), source, tokens };
  return {
    reply: "I don’t have enough information to give you a reliable answer.",
    reason: "Unanswered question",
    tokens,
  };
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
    let history: Message[] = [];
    if (!chat) {
      const { rows } = await client.query(
        "INSERT INTO conversations(guest_hash) VALUES($1) RETURNING id,state",
        [browserHash(token)],
      );
      chat = rows[0];
    } else {
      const { rows } = await client.query<Message>(
        "SELECT role,body,source FROM messages WHERE chat=$1 ORDER BY id DESC LIMIT 8",
        [chat.id],
      );
      history = rows.reverse();
    }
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
    // Side questions carry the same draft forward. Only a new booking step moves the controls.
    const answered = source?.endsWith(".md") && source !== safety && !reason;
    const draft: Draft | undefined = rest.draft ?? (answered ? chat.state.draft : undefined);
    const showsVisit = !!draft && draft !== chat.state.draft;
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
      const destination = reason.startsWith("Refund") ? "the office for manager review" : "the office";
      const report = reason === conductComplaint.reason ? "your report about the technician" : "this";
      reply += `\nI’ve passed ${report} to ${destination}. They’ll reply here within one business day.`;
      if (source === safety)
        reply += `\nFor repair follow-up, call ${office}. Don’t wait for our reply to get help.`;
      else if (reason === conductComplaint.reason) reply += `\nYou can also reach the office at ${office}.`;
      else {
        reply += `\nUrgent? Call ${office}.`;
        if (!contact) reply += "\nFor a callback, send your name and phone number.";
      }
    } else if (chat.state.waitingContact && contact && !input.details) {
      await client.query("UPDATE handoffs SET contact=$1,updated_at=now() WHERE chat=$2", [
        input.message.slice(0, 250),
        chat.id,
      ]);
    }
    const state = {
      draft: draft?.reschedule ? undefined : draft,
      draftMessageId: draft && !showsVisit ? chat.state.draftMessageId : undefined,
      managed: rest.managed,
      order,
      orderExpires: order ? (rest.orderExpires ?? Date.now() + 5 * 60_000) : undefined,
      pendingCancellation: rest.pendingCancellation || undefined,
      offer: rest.offer,
      failures: failures ?? chat.state.failures,
      booked,
      staff,
      needsReply: !!reason || forStaff || chat.state.needsReply,
      waitingContact: !!(reason || chat.state.waitingContact) && (!contact || (!!input.details && !reason)),
    };
    // Save both messages and the new state in one round trip. The first message of a
    // brand-new chat is not visible to the summary subquery until this statement finishes.
    const {
      rows: [summary],
    } = await client.query(
      `WITH saved AS (
        INSERT INTO messages(chat,role,body,source,input_tokens,output_tokens)
        SELECT $1,role,body,source,input_tokens,output_tokens
        FROM (VALUES
          (1,'user',$2::text,NULL,0,0),
          (2,'assistant',$3::text,$4::text,$5::int,$6::int)
        ) AS turn(position,role,body,source,input_tokens,output_tokens)
        WHERE body IS NOT NULL ORDER BY position
        RETURNING id,role
      ), notified AS (
        UPDATE handoffs SET updated_at=now() WHERE chat=$1 AND $3 IS NULL
      )
      UPDATE conversations SET state=CASE WHEN $8 THEN
        jsonb_set($7::jsonb,'{draftMessageId}',(SELECT to_jsonb(id::text) FROM saved WHERE role='assistant'))
        ELSE $7::jsonb END,updated_at=now() WHERE id=$1
      RETURNING id, updated_at AS updated,
        left(coalesce((SELECT body FROM messages WHERE chat=$1 AND role='user' ORDER BY id LIMIT 1),$2),80) AS title,
        EXISTS(SELECT 1 FROM handoffs WHERE chat=$1) AS office`,
      [
        chat.id,
        userMessage,
        forStaff ? null : source === "Verified order" ? hiddenOrder : reply,
        source,
        tokens?.input ?? 0,
        tokens?.output ?? 0,
        JSON.stringify(state),
        showsVisit && !draft?.reschedule,
      ],
    );
    await client.query("COMMIT");
    return {
      chat: chat.id as string,
      summary: { ...summary, title: chatTitle(summary.title), booked, unread: 0 },
      userMessage,
      token,
      reply,
      source,
      draft,
      showsVisit,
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
