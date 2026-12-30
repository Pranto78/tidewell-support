import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  appliances,
  areaProblem,
  closedDay,
  closedWindow,
  dayLabel,
  exclusion,
  firstDay,
  formSchema,
  fullAddress,
  lastDay,
  matchArea,
  nextOpenings,
  parseCoverage,
  windows,
  type Area,
  type Details,
  type Draft,
  type Openings,
} from "./visit-rules";
import { mentionsSupported, otherItem } from "./scope";

type Queryable = Pool | PoolClient;

// Neighbourhood names to spot in a chat message. The service-area document decides who we visit.
export const areaPattern = /\b(Harlow Bay Central|Eastgate|Marlow Heights|Pinecrest|Old Harbou?r|Fenwick)\b/i;
const patterns = [
  /\b(washers?|washing machines?)\b/i,
  /dish\s*washer/i,
  /dryer/i,
  /\bfrid?ge?s?\b|refrig/i,
  /freezer/i,
  /oven/i,
  /cooktop|cook top/i,
  /microwave/i,
];

export type BookingResult = { reply: string; draft?: Draft; reason?: string; booked?: boolean };

export function eligible(day: string, window: string, zone: Area["zone"], appliance: string) {
  const type = appliances.indexOf(appliance);
  if (type < 0 || !windows.some((w) => w === window) || closedDay(day) || closedWindow(day, window))
    return [];
  const weekday = new Date(day + "T00:00:00Z").getUTCDay();
  const staff: string[] = [];
  if (zone === "A" && type < 3 && weekday <= 5) staff.push("Tom Alvarez");
  if (type === 3 || type === 4) staff.push("Grace Lin");
  if (type >= 5 && weekday >= 2) staff.push("Dev Patel");
  if (weekday <= 4) staff.push("Sam Okafor");
  return staff;
}

export async function coverage(client: Queryable) {
  const { rows } = await client.query("SELECT body FROM documents WHERE source='company/service-areas.md'");
  return parseCoverage(rows[0]?.body ?? "");
}

type Slot = { day: string; window: string; tech: string; place: number };

export async function freeSlots(client: Queryable, zone: Area["zone"], appliance: string) {
  const { rows } = await client.query(
    `SELECT visit_day::text AS day, window_label, technician, place
    FROM visits WHERE cancelled_at IS NULL AND visit_day BETWEEN $1 AND $2`,
    [firstDay, lastDay],
  );
  const taken = new Set(rows.map((r) => [r.day, r.window_label, r.technician, r.place].join("/")));
  const slots: Slot[] = [];
  for (let i = Number(firstDay.slice(-2)); i <= Number(lastDay.slice(-2)); i++) {
    const day = "2026-12-" + String(i).padStart(2, "0");
    for (const window of windows)
      for (const tech of eligible(day, window, zone, appliance))
        for (const place of [1, 2])
          if (!taken.has([day, window, tech, place].join("/"))) slots.push({ day, window, tech, place });
  }
  return slots;
}

// Customers see open windows only, never technicians or how many places are left.
function byDay(slots: Slot[]) {
  const open: Openings = {};
  for (const { day, window } of slots) {
    open[day] ??= [];
    if (!open[day].includes(window)) open[day].push(window);
  }
  return open;
}

export async function visitOptions(client: Queryable, areaName: string, appliance: string) {
  const covered = await coverage(client);
  const area = matchArea(areaName, covered);
  const open =
    area && appliances.includes(appliance) ? byDay(await freeSlots(client, area.zone, appliance)) : undefined;
  return { ...covered, open };
}

export function describe(d: Details) {
  return [d.name, d.phone, fullAddress(d), d.brand + " " + d.appliance, d.fault, d.day + " " + d.window].join(
    " · ",
  );
}

// A request to arrange service can include a fault and deadline in the same message.
export function requestsVisit(text: string) {
  const information =
    /\b(?:prices?|costs?|fees?|quote|policy|rules|requirements?|before booking|what .*need .*book(?:ing)?|how much|how (?:do|can) i (?:fix|repair)|how long|invoice|receipt|paid|payments?|pay|deposit|warranty|arrival|refund\w*|money back|charges?|charged)\b/i;
  const otherIntent =
    /\b(?:(?:don['’]t|do not) (?:want|book|need)|cancel|reschedule|existing booking|my booking (?:status|number)|already booked|previous visit|last repair)\b/i;
  if (information.test(text) || otherIntent.test(text)) return false;
  if (/\b(?:book|booking|schedule|reserve|arrange|availability|available slots?)\b/i.test(text)) return true;
  if (
    /(?:^|\b(?:please|then|ok(?:ay)?|now|and|can you|could you)[, ]+)(?:fix|repair) (?:my|our)\b/i.test(text)
  )
    return true;
  if (
    mentionsSupported(text) &&
    /\brepairs?[.! ]*$/i.test(text) &&
    !/^(?:do|does|can|how|what|which|who|is|should)\b/i.test(text)
  )
    return true;
  const service =
    /\b(?:repair(?:ed|s)?|fix(?:ed)?|visit|appointment|technician|come (?:out|over|tomorrow|today)|send someone)\b/i;
  const request = /\b(?:need(?:s)?|want|please|would like|i['’]d like|can you send|could you send)\b/i;
  const time = /\b(?:today|tomorrow|same.day|morning|afternoon|evening|dec(?:ember)?|asap|urgent(?:ly)?)\b/i;
  return service.test(text) && (request.test(text) || time.test(text));
}

export function readDraft(text: string, previous: Draft = {}) {
  const draft = { ...previous };
  delete draft.confirm;
  const area = text.match(areaPattern)?.[0];
  if (area) draft.area = area;
  const type = patterns.findIndex((rx) => rx.test(text));
  if (type >= 0)
    draft.appliance =
      /dryer|oven|cooktop|microwave/.test(appliances[type]) && !/electric|built[- ]?in/i.test(text)
        ? undefined
        : appliances[type];
  if (type >= 0 && previous.appliance && draft.appliance !== previous.appliance) delete draft.fault;
  const fault = text.match(
    /\b(?:(?:not|isn['’]t|stop(?:s|ped)?|won['’]t|doesn['’]t) (?:cool(?:ing)?|freez(?:e|ing)|drain(?:ing)?|heat(?:ing)?|spin(?:ning)?|start(?:ing)?|work(?:ing)?|turn(?:ing)? on)|too warm|freezing food|no power|making (?:a )?(?:loud |strange )?noise)\b/i,
  );
  if (fault) draft.fault = fault[0];
  const day = text.match(/\b(?:dec(?:ember)?\s+(\d{1,2})|(\d{1,2})(?:st|nd|rd|th)?\s+dec(?:ember)?)/i);
  const date = text.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
  if (date) draft.day = date;
  else if (day) draft.day = "2026-12-" + (day[1] || day[2]).padStart(2, "0");
  else if (/tomorrow/i.test(text)) draft.day = "2026-12-02";
  else if (/today|same.day/i.test(text)) draft.day = "2026-12-01";
  const index = [/morning|0?8:00/i, /afternoon|12:00-16/i, /evening|16:00-19/i].findIndex((rx) =>
    rx.test(text),
  );
  if (index >= 0) draft.window = windows[index];
  return draft;
}

// Carry only the appliance, symptom and requested timing into a new form. Never copy old contact or verification details.
export function visitDraft(text: string, recent: string[], previous?: Draft) {
  if (previous) return readDraft(text, previous);
  let context: Draft = {};
  for (const turn of recent) {
    if (
      /^(?:cancel|never ?mind|stop|confirm booking|order details submitted|check my visit details)\b|·|\bTW[- ]?\d{4}\b/i.test(
        turn,
      ) ||
      exclusion(turn) ||
      otherItem(turn)
    ) {
      context = {};
      continue;
    }
    const { appliance, fault, day, window } = readDraft(turn, context);
    context = {};
    if (appliance) context.appliance = appliance;
    if (fault) context.fault = fault;
    if (requestsVisit(turn)) {
      if (day) context.day = day;
      if (window) context.window = window;
    }
  }
  return readDraft(text, context);
}

// New bookings continue the TW- numbering from 2001. The lock keeps simultaneous bookings from sharing an ID.
async function nextOrderId(client: PoolClient) {
  await client.query("SELECT pg_advisory_xact_lock(hashtext('tidewell-order-id'))");
  const { rows } = await client.query(`SELECT greatest(2000,
    (SELECT max(substr(id,4)::int) FROM orders),
    (SELECT max(substr(customer->>'reference',4)::int) FROM visits)) + 1 AS number`);
  return "TW-" + rows[0].number;
}

export async function booking(
  client: PoolClient,
  chat: string,
  draft: Draft,
  confirm = false,
): Promise<BookingResult> {
  const { appliance = "", day = "", window = "" } = draft;
  const denied = exclusion([appliance, draft.brand, draft.fault].join(" "));
  if (denied) return { reply: denied };
  if (day === "2026-12-01")
    return {
      reply: "Same-day requests need a free technician before 10 am and add $40.",
      reason: "Same-day visit",
    };
  if (day && (day < firstDay || day > lastDay))
    return {
      reply: "I can check dates from 2 to 31 December 2026 here.",
      reason: "Date outside the booking calendar",
    };
  const retry = { ...draft, confirm: undefined };
  const covered = await coverage(client);
  const area = draft.area ? matchArea(draft.area, covered) : undefined;
  if (draft.area && !area)
    return {
      reply: areaProblem(draft.area, covered) + " Is the visit for one of these neighbourhoods?",
      draft: retry,
    };
  if (!area || !appliance)
    return {
      reply:
        (appliance && draft.fault
          ? "I’m sorry your " + appliance + " is giving you trouble. Let’s get it sorted. "
          : "Happy to help! ") +
        "I can check availability for " +
        (appliance ? "your " + appliance : "a repair visit") +
        (day ? " on " + dayLabel(day) + " 2026" : "") +
        ". Fill in the form below. Nothing is reserved until you confirm.",
      draft,
    };
  draft = { ...draft, area: area.name };
  retry.area = area.name;

  const slots = await freeSlots(client, area.zone, appliance);
  const open = byDay(slots);
  const available = slots.filter((s) => s.day === day && s.window === window);
  const visit = "your " + appliance + " in " + area.name;
  if (!available.length) {
    const options = nextOpenings(open, day || firstDay);
    if (!options.length)
      return { reply: "There are no matching visits left in December.", reason: "No available visit" };
    const asked = day && (window || !open[day]?.length);
    const why = asked && (closedDay(day) ?? (window && closedWindow(day, window)));
    return {
      reply:
        (asked
          ? `Sorry, ${dayLabel(day)}${window && ", " + window} is unavailable for ${visit}.${why ? " " + why : ""} `
          : `I can help with ${visit}. `) +
        "Available windows include:\n" +
        options.map((s) => "• " + dayLabel(s.day) + ", " + s.window).join("\n") +
        "\nPick the one that suits you in the form below.",
      draft: retry,
    };
  }
  const checked = formSchema.safeParse(draft);
  if (!checked.success)
    return {
      reply: `Good news, ${dayLabel(day)}, ${window} is open for ${visit}. Add the remaining details in the form below. Nothing is reserved until you confirm.`,
      draft: retry,
    };
  const details = checked.data;
  if (!confirm || !draft.confirm)
    return {
      reply: [
        "That time is open. Please confirm this visit before I reserve it.",
        "When · " + dayLabel(day) + ", " + window,
        "Where · " + fullAddress(details),
        "Appliance · " + details.brand + " " + appliance,
        "Problem · " + details.fault,
        "Name · " + details.name,
        "Phone · " + details.phone,
        "Diagnostic fee · $79, waived if you approve the repair during the visit",
        "Travel fee · " + (area.zone === "B" ? "$25" : "None"),
        "Please have an adult home for the full window.",
      ].join("\n"),
      draft: { ...details, confirm: randomUUID() },
    };
  const reference = await nextOrderId(client);
  const customer = JSON.stringify({ ...details, address: fullAddress(details), reference });
  for (const { tech, place } of available) {
    const result = await client.query(
      `INSERT INTO visits(id,chat,technician,visit_day,window_label,place,customer)
      VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
      [draft.confirm, chat, tech, day, window, place, customer],
    );
    if (result.rowCount)
      return {
        reply: [
          "You’re all set! Your visit is booked.",
          "Order ID · " + reference,
          "When · " + dayLabel(day) + ", " + window,
          "Where · " + fullAddress(details),
          "Appliance · " + details.brand + " " + appliance,
          "Please save your order ID. To check your visit later, choose Order status and enter the ID with the last four digits of your phone number.",
          "The technician will call before arriving. Please have an adult home for the full window.",
        ].join("\n"),
        booked: true,
      };
  }
  return { reply: "Sorry, that window just filled up. Please pick another open time below.", draft: details };
}
