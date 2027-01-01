import { appliances } from "./visit-rules";

// Replies are saved as plain text. A line starting with "› " is a button and "📍 " marks a place.
// Shared by the chat page and the server. Keep database and Node imports out of this file.
const messages: Record<string, string> = {
  "Visit prices": "How much is a visit?",
  "Service areas": "Do you cover my area?",
  "Order status": "Check my order status",
  "Book a repair": "Book a repair visit",
  "Ask the office": "Speak to a person",
  "Change my visit": "Reschedule my visit",
};

/** The message a button sends. An appliance button goes straight to the booking form. */
export function choiceMessage(label: string) {
  const name = label.toLowerCase();
  if (appliances.includes(name)) return `Book ${/^[aeiou]/.test(name) ? "an" : "a"} ${name} repair`;
  // An order button shows the appliance too, but only its ID is sent.
  const order = label.match(/^TW-\d{4}/)?.[0];
  return order ? "Track " + order : (messages[label] ?? label);
}

export const buttons = (labels: string[]) => labels.map((label) => "\n› " + label).join("");
const title = (name: string) => name[0].toUpperCase() + name.slice(1);

export const menu = buttons([
  "Book a repair",
  "Visit prices",
  "Service areas",
  "Order status",
  "Ask the office",
]);
export const applianceButtons = buttons(appliances.map(title));

const kinds: [string, RegExp][] = [
  ["dishwasher", /\bdish\s*wash\w*/],
  ["washing machine", /\bwashers?\b|\bwashing machin\w*/],
  ["dryer", /\b(?:tumble |clothes )?dr[iy]ers?\b/],
  ["freezer", /\bfree[sz]ers?\b/],
  ["refrigerator", /\bfrid?ge?s?\b|\brefrig\w*/],
  ["oven", /\bovens?\b/],
  ["cooktop", /\bcook\s?tops?\b/],
  ["stove", /\bstoves?\b/],
  ["microwave", /\bmicro\s?wav\w*/],
];

// Older replies and some model answers spell out the whole catalog in prose.
// Only offer booking choices for a full list, never for a single appliance or a comparison.
export function withApplianceChoices(body: string) {
  if (body.includes("› ")) return body;
  const text = body.toLowerCase();
  const fullList = appliances.every((name) =>
    kinds.some(([kind, pattern]) => name.endsWith(kind) && pattern.test(text)),
  );
  return fullList ? body + applianceButtons : body;
}

// Words around a name that add nothing to it, such as "my old dishwasher is not working".
const filler =
  /\b(?:it['’]?s|it is|i mean|i|my|the|an?|our|this|that|old|new|please|need|with|have|having|has|is|are|in|on|not work(?:ing)?|working|stop(?:s|ped)? work(?:ing)?|broken?|broke|problem|issue|trouble|help|and|electric|built[- ]?in)\b|[^a-z]+/g;
const bare = (text: string) => text.toLowerCase().replace(filler, " ").trim().replace(/\s+/g, " ");

function distance(a: string, b: string) {
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

function kindOf(text: string) {
  const lower = text.toLowerCase();
  const kind = kinds.find(([, pattern]) => pattern.test(lower));
  if (kind) return bare(lower.replace(kind[1], " ")) ? undefined : kind[0];
  // A longer name with a slip, such as "dishwaser" or "refrigarator".
  const typed = bare(text);
  return ["washing machine", "dishwasher", "refrigerator", "microwave"].find(
    (name) => typed && distance(typed, name) <= (name.length > 9 ? 2 : 1),
  );
}

export type Question = { reply: string; offer?: string };

function askAbout(kind: string, text: string): Question {
  const electric = /electric/i.test(text);
  if (kind === "stove")
    return {
      reply:
        (electric ? "Which part needs help?" : "Is your stove electric or gas?") +
        buttons(["Electric cooktop", "Electric oven", ...(electric ? [] : ["Gas stove"])]),
    };
  if (kind === "microwave" && !/built[- ]?in/i.test(text))
    return {
      reply:
        "Is your microwave built in or on the countertop?" +
        buttons(["Built-in microwave", "Countertop microwave"]),
      offer: kind,
    };
  if (["dryer", "oven", "cooktop"].includes(kind) && !electric)
    return {
      reply: `Is your ${kind} electric or gas?` + buttons(["Electric " + kind, "Gas " + kind]),
      offer: kind,
    };
  const offer = appliances.find((name) => name.endsWith(kind))!;
  return {
    reply: `Do you need your ${offer} repaired?` + buttons(["Yes, book a repair", "No, something else"]),
    offer,
  };
}

/** The customer sent only an appliance name. Ask whether it needs a repair, or which type it is. */
export function applianceQuestion(text: string): Question | undefined {
  const lower = text.toLowerCase();
  const both = /\bfree[sz]ers?\b/.test(lower) && /\bfrid?ge?s?\b|\brefrig/.test(lower);
  if (
    /^freez(?:e|ing)?$/.test(bare(text)) ||
    (both && !bare(lower.replace(kinds[3][1], " ").replace(kinds[4][1], " ")))
  )
    return { reply: "Do you mean a freezer or a refrigerator?" + buttons(["Freezer", "Refrigerator"]) };
  const kind = kindOf(text);
  return kind ? askAbout(kind, text) : undefined;
}

/** For a longer message about one of our appliances when the model can't be reached. */
export function repairQuestion(text: string): Question | undefined {
  const kind = kinds.find(([, pattern]) => pattern.test(text.toLowerCase()))?.[0];
  return kind ? askAbout(kind, text) : undefined;
}

const drain = /\bdrain|water (?:left|stays|sits|standing)/i;
// The checks our troubleshooting document says are safe to share.
const checks: { kinds?: string[]; symptom: RegExp; steps: string[] }[] = [
  {
    kinds: ["refrigerator"],
    symptom:
      /too warm|not (?:staying )?(?:cool|cold)|(?:isn|won|doesn)['’]?t (?:stay |get )?(?:cool|cold)|stop(?:s|ped)? cooling/i,
    steps: [
      "Check that the door seals close",
      "Move food away from the vents inside",
      "Set the temperature to 37 F (3 C)",
    ],
  },
  {
    kinds: ["dishwasher"],
    symptom: drain,
    steps: [
      "Unplug it first",
      "Clean the filter at the bottom of the tub",
      "Check that the drain hose isn’t kinked",
    ],
  },
  {
    kinds: ["washing machine"],
    symptom: drain,
    steps: ["Unplug it and put a towel down", "Clean the drain pump filter behind the small front panel"],
  },
  {
    kinds: ["dryer"],
    symptom: /too long|\bslow|not dry|(?:isn|won|doesn)['’]?t dry/i,
    steps: ["Unplug it first", "Clean the lint filter", "Check that the vent hose isn’t blocked"],
  },
  {
    symptom: /no power|(?:won|doesn)['’]?t (?:turn|switch) on|not (?:turning|switching) on/i,
    steps: ["Check the breaker", "Try another socket"],
  },
];

/** Safe checks for a known problem. Earlier messages say which appliance it is about. */
export function simpleChecks(text: string, recent: string[]): Question | undefined {
  if (/pric|cost|how much|warrant|refund|\bgas\b/i.test(text)) return;
  const kindIn = (turn: string) => kinds.find(([, pattern]) => pattern.test(turn.toLowerCase()))?.[0];
  const about = [text, ...recent.toReversed()].find(kindIn);
  const kind = about && !/\bgas\b/i.test(about) ? kindIn(about) : undefined;
  const offer = kind && appliances.find((name) => name.endsWith(kind));
  const check = offer && checks.find((c) => (!c.kinds || c.kinds.includes(kind)) && c.symptom.test(text));
  if (!check) return;
  return {
    reply:
      `Try these quick checks on your ${kind} first.` +
      check.steps.map((step) => "\n• " + step).join("") +
      "\nStill having trouble?" +
      buttons(["Yes, book a repair", "No, something else"]),
    offer,
  };
}

/** A short answer to "electric or gas?" only makes sense with the appliance it describes. */
export function withKind(text: string, offer?: string) {
  const type = text.match(
    /^(?:it['’]?s |it is )?(?:an? )?(electric|gas|built[- ]?in|counter ?top)(?: one)?[.! ]*$/i,
  );
  return type && offer && !appliances.includes(offer) ? type[1] + " " + offer : text;
}

export const saysYes = (text: string) =>
  /^(?:y|ya|yes|yeah|yep|yup|sure|ok(?:ay)?|please|of course|correct|right)(?:[, ]+(?:please|sure|i do|i need|it does|book it|book a repair))*[.! ]*$/i.test(
    text,
  );
export const saysNo = (text: string) =>
  /^no(?:pe)?(?:[, ]+(?:something else|thanks|thank you))?[.! ]*$/i.test(text);
