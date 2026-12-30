import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";

export const windows = ["08:00-12:00", "12:00-16:00", "16:00-19:00"] as const;
export const areas = [
  "Harlow Bay Central",
  "Eastgate",
  "Marlow Heights",
  "Pinecrest",
  "Old Harbor",
  "Fenwick",
];
export const appliances = [
  "washing machine",
  "dishwasher",
  "electric dryer",
  "refrigerator",
  "freezer",
  "electric oven",
  "electric cooktop",
  "built-in microwave",
];
const areaPattern = new RegExp("\\b(" + areas.join("|") + ")\\b", "i");
const patterns = [
  /\b(washer|washing machine)\b/i,
  /dish\s*washer/i,
  /dryer/i,
  /fridge|refrigerator/i,
  /freezer/i,
  /oven/i,
  /cooktop|cook top/i,
  /microwave/i,
];

export const formSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3)
    .max(90)
    .regex(/\S+\s+\S+/),
  phone: z
    .string()
    .trim()
    .regex(/^[\d+(). -]{7,24}$/)
    .refine((p) => p.replace(/\D/g, "").length >= 7),
  address: z.string().trim().min(5).max(150),
  appliance: z.string().refine((a) => appliances.includes(a)),
  brand: z.string().trim().min(1).max(60),
  fault: z.string().trim().min(3).max(300),
  day: z.iso.date(),
  window: z.enum(windows),
});
export type Details = z.infer<typeof formSchema>;
export type Draft = Partial<Details> & { confirm?: string };
export type BookingResult = { reply: string; draft?: Draft; reason?: string; booked?: boolean };

export function exclusion(text: string) {
  if (/\b(gas(?:[- ]powered)?|propane)\b/i.test(text) && !/not gas|non-gas/i.test(text))
    return "We can’t service gas appliances. Please contact a licensed gas specialist.";
  if (/\b(vellmar|osterby)\b/i.test(text))
    return "Vellmar and Osterby repairs require factory certification. Please contact the manufacturer.";
  if (/dunmore|ashby/i.test(text))
    return "We no longer visit Dunmore or Ashby. The office reviews existing warranty claims individually.";
  if (
    /commercial|restaurant|counter[- ]?top|toaster|kettle|coffee (maker|machine)|air condition|television|\btv\b|blender/i.test(
      text,
    )
  )
    return "We don’t service that equipment. We handle listed household appliances, including built-in microwaves only.";
}

function zone(address: string) {
  const area = address.match(areaPattern)?.[0];
  if (!area) return null;
  return areas.slice(0, 3).some((a) => a.toLowerCase() === area.toLowerCase()) ? "A" : "B";
}

export function eligible(day: string, window: string, address: string, appliance: string) {
  const area = zone(address);
  const type = appliances.indexOf(appliance);
  const weekday = new Date(day + "T00:00:00Z").getUTCDay();
  if (
    !area ||
    type < 0 ||
    !z.iso.date().safeParse(day).success ||
    day < "2026-12-02" ||
    day > "2026-12-31" ||
    !windows.some((w) => w === window) ||
    !weekday ||
    (weekday === 6 && window === windows[2]) ||
    ["2026-12-24", "2026-12-25", "2026-12-26"].includes(day)
  )
    return [];
  const staff: string[] = [];
  if (area === "A" && type < 3 && weekday <= 5) staff.push("Tom Alvarez");
  if (type === 3 || type === 4) staff.push("Grace Lin");
  if (type >= 5 && weekday >= 2) staff.push("Dev Patel");
  if (weekday <= 4) staff.push("Sam Okafor");
  return staff;
}

export function describe(d: Details) {
  return [d.name, d.phone, d.address, d.brand + " " + d.appliance, d.fault, d.day + " " + d.window].join(
    " · ",
  );
}

// A request to arrange service can include a fault and deadline in the same message.
export function requestsVisit(text: string) {
  const information =
    /\b(?:prices?|costs?|fees?|quote|policy|rules|requirements?|before booking|what .*need to book|how much|how (?:do|can) i (?:fix|repair))\b/i;
  const otherIntent =
    /\b(?:(?:don['’]t|do not) (?:want|book|need)|cancel|reschedule|existing booking|my booking (?:status|number))\b/i;
  if (information.test(text) || otherIntent.test(text)) return false;
  if (/\b(?:book|booking|schedule|reserve|arrange|availability|available slots?)\b/i.test(text)) return true;
  const service =
    /\b(?:repair(?:ed|s)?|fix(?:ed)?|visit|appointment|technician|come (?:out|over)|send someone)\b/i;
  const request = /\b(?:need(?:s)?|want|please|would like|i['’]d like|can you send|could you send)\b/i;
  const time = /\b(?:today|tomorrow|same.day|morning|afternoon|evening|dec(?:ember)?|asap|urgent(?:ly)?)\b/i;
  return service.test(text) && (request.test(text) || time.test(text));
}

export function readDraft(text: string, previous: Draft = {}) {
  const draft = { ...previous };
  delete draft.confirm;
  const area = text.match(areaPattern)?.[0];
  if (area && !draft.address?.toLowerCase().includes(area.toLowerCase())) draft.address = area;
  const type = patterns.findIndex((rx) => rx.test(text));
  if (type >= 0)
    draft.appliance =
      /dryer|oven|cooktop|microwave/.test(appliances[type]) && !/electric|built[- ]?in/i.test(text)
        ? undefined
        : appliances[type];
  if (type >= 0 && previous.appliance && draft.appliance !== previous.appliance) delete draft.fault;
  const fault = text.match(
    /\b(?:(?:not|isn['’]t|stopped|won['’]t|doesn['’]t) (?:cool(?:ing)?|freez(?:e|ing)|drain(?:ing)?|heat(?:ing)?|spin(?:ning)?|start(?:ing)?|work(?:ing)?|turn(?:ing)? on)|too warm|freezing food|no power|making (?:a )?(?:loud |strange )?noise)\b/i,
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
    if (/^(?:cancel|never ?mind|stop|confirm booking)\b|·|\bTW[- ]?\d{4}\b/i.test(turn) || exclusion(turn)) {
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

function display(day: string) {
  return new Date(day + "T00:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export async function booking(
  client: PoolClient,
  chat: string,
  draft: Draft,
  confirm = false,
): Promise<BookingResult> {
  const { address = "", appliance = "", day = "", window } = draft;
  const denied = exclusion([address, appliance, draft.brand, draft.fault].join(" "));
  if (denied) return { reply: denied };
  if (day === "2026-12-01")
    return {
      reply: "Same-day requests need a free technician before 10 am and add $40.",
      reason: "Same-day visit",
    };
  if (day && (!z.iso.date().safeParse(day).success || day < "2026-12-02" || day > "2026-12-31"))
    return {
      reply: "I can check dates from 2 to 31 December 2026 here.",
      reason: "Date outside the booking calendar",
    };
  if (address && !zone(address))
    return {
      reply: "That address is outside our six service areas. Check the neighbourhood before trying again.",
      draft: { ...draft, confirm: undefined },
    };
  if (!address || !appliance)
    return {
      reply:
        "I can check availability for " +
        (appliance ? "your " + appliance : "a repair visit") +
        (day ? " on " + display(day) : "") +
        ". Complete the form below and select Check availability. You’ll review the visit before confirming.",
      draft,
    };

  const { rows } = await client.query(`SELECT visit_day::text AS day, window_label, technician, place
    FROM visits WHERE visit_day BETWEEN '2026-12-02' AND '2026-12-31'`);
  function openings(date: string, label: string) {
    return eligible(date, label, address, appliance).flatMap((tech) =>
      [1, 2]
        .filter(
          (place) =>
            !rows.some(
              (r) => r.day === date && r.window_label === label && r.technician === tech && r.place === place,
            ),
        )
        .map((place) => ({ tech, place })),
    );
  }
  const available = window && day ? openings(day, window) : [];
  if (!available.length) {
    const options: string[] = [];
    for (let i = Math.max(2, Number(day.slice(-2))); i <= 31 && options.length < 3; i++) {
      const date = "2026-12-" + String(i).padStart(2, "0");
      for (const w of windows) if (openings(date, w).length) options.push(display(date) + " " + w);
    }
    if (!options.length)
      return { reply: "There are no later matching visits in December.", reason: "No available visit" };
    const intro = day && window ? "That window is unavailable." : "Here are some options.";
    return {
      reply:
        intro +
        " Available windows include " +
        options.slice(0, 3).join(", ") +
        ". Please select a window and complete the form.",
      draft: { ...draft, confirm: undefined },
    };
  }
  const checked = formSchema.safeParse(draft);
  if (!checked.success || address.replace(areaPattern, "").replace(/[,.\s-]/g, "").length < 3)
    return {
      reply:
        "Please include your full name, phone, street address with neighbourhood, appliance, brand and fault so I can check the visit.",
      draft: { ...draft, confirm: undefined },
    };
  const details = checked.data;
  if (!confirm || !draft.confirm)
    return {
      reply:
        "Please confirm this visit before I reserve it.\n" +
        describe(details) +
        "\nDiagnostic fee $79, waived if you approve the repair during the visit. " +
        (zone(address) === "B" ? "Travel adds $25." : "No travel fee.") +
        " An adult must be home for the full window.",
      draft: { ...details, confirm: randomUUID() },
    };
  for (const { tech, place } of available) {
    const result = await client.query(
      `INSERT INTO visits(id,chat,technician,visit_day,window_label,place,customer)
      VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
      [draft.confirm, chat, tech, day, window, place, JSON.stringify(details)],
    );
    if (result.rowCount)
      return {
        reply:
          "Your visit is booked for " +
          display(day) +
          ", " +
          window +
          ". The technician will call before arriving. Please have an adult home for the whole window.",
        booked: true,
      };
  }
  return { reply: "That window just filled up. Please select another time.", draft: details };
}
