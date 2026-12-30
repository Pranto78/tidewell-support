import type { Pool, PoolClient } from "pg";

// What the assistant helps with, and what it keeps private. These checks run in code, before the model.

const supported =
  /\bwashers?\b|washing machine|dish\s*washer|dryer|\bfrid?ge?s?\b|refrig|freezer|\boven|cook\s?top|\bstoves?\b|microwave/i;

// Household names that can only mean something we don't repair.
const otherItems =
  /\b(?:(?:hair|blow|hand)[- ]?dryer|(?:hair |beard |hedge |grass )?trimmer|(?:electric )?shaver|razor|hair clipper|hair straightener|curling iron|(?:steam|clothes) iron|vacuum(?: cleaner)?|hoover|sewing machine|(?:coffee|espresso) (?:machine|maker)|kettle|toaster(?: oven)?|blender|juicer|(?:food|stand|hand) (?:processor|mixer)|air fryer|(?:rice|slow|pressure) cooker|television|tv|laptop|printer|smart\s?phone|iphone|camera|headphone|earbud|playstation|xbox|game console|air[- ]?condition(?:er|ing)|hvac|furnace|boiler|(?:water|space) heater|heat pump|ceiling fan|(?:de)?humidifier|air purifier|garbage disposal|range hood|lawn\s?mower|pressure washer|generator|garage door)s?\b/i;
const repairTalk =
  /\b(?:fix|repair|mend|servic|broke|damaged|not working|stop(?:s|ped)? working|won['’]?t|doesn['’]?t|isn['’]?t|problem|issue|trouble|look at|help with|book|handle|cover|how much|price|cost)/i;

// These words turn up in ordinary messages too, such as "my phone is 555 0100", so the repair must be about them.
const everyday = "(?:mobile |cell )?phone|computer|car|bike|bicycle|motorbike|scooter|truck|van|watch|toilet";
const repairOfEveryday = new RegExp(
  `\\b(?:fix|repair|mend|service)(?:ing)? (?:my |our |the |an? |your )?(${everyday})s?\\b(?!\\s*(?:number|no\\b|is\\b|:|\\d))|\\b(?:my|our|the) (${everyday}) (?:is |has |was |got )?(?:broken?|not working|stop(?:s|ped)? working|won['’]?t|doesn['’]?t work)`,
  "i",
);

/** Mentions an appliance we may repair. The model can never turn these away. */
export const mentionsSupported = (text: string) => supported.test(text);

/** The item a customer wants repaired when it is clearly not one of ours. */
export function otherItem(text: string) {
  const everydayItem = text.match(repairOfEveryday);
  const item = everydayItem ? everydayItem[1] || everydayItem[2] : text.match(otherItems)?.[0];
  if (!item || supported.test(text.replace(item, ""))) return;
  const alone = text.trim().split(/\s+/).length <= item.split(" ").length + 2;
  if (!everydayItem && !alone && !repairTalk.test(text)) return;
  return /^tvs?$/i.test(item) ? "TV" : item.toLowerCase().replace(/s$/, "");
}

const generic = new Set(
  "appliance appliances machine machines unit equipment item thing something someone anything it this that them these one repair repairs visit booking book appointment technician person engineer house home kitchen apartment flat place address area problem issue fault time slot window day date week quote job order call service bit lot few by on in at and or for from to me my the a an is please tomorrow today now asap soon needed up out own family mom mum dad mother father wife husband".split(
    " ",
  ),
);

/** The request names something we don't recognise. It may be a typo or another item, so the model decides. */
export function unknownItem(text: string) {
  if (supported.test(text)) return false;
  const named = text
    .toLowerCase()
    .matchAll(
      /\b(?:(?:fix|repair|mend)(?:ing)? (?:my |our |the |an? |this )?|(?:my|our|an?) )(?:(?:old|new|broken|electric|kitchen|home|household) )*([a-z]+)/g,
    );
  return [...named].some(([, name]) => !generic.has(name));
}

/** Reads the "We repair" list from the reviewed appliance document. */
export function parseRepairs(document: string) {
  const section = document.split(/^## /m).find((part) => /^We repair\b/i.test(part)) ?? "";
  return [...section.matchAll(/^- (.+)$/gm)].map(([, name]) => name.trim());
}

export const appliancesSource = "company/appliances-we-service.md";

/** A kind no, followed by what we can repair. */
export async function notRepaired(client: Pool | PoolClient, opening: string) {
  const { rows } = await client.query("SELECT body FROM documents WHERE source=$1", [appliancesSource]);
  const list = parseRepairs(rows[0]?.body ?? "");
  return {
    reply: list.length
      ? [
          opening + " Here’s what we do repair:",
          ...list.map((name) => "• " + name),
          "If one of these ever gives you trouble, I’d be glad to help. Is there one you’d like looked at?",
        ].join("\n")
      : opening,
    source: appliancesSource,
  };
}

export const sorryItem = (item?: string) =>
  (item ? `I’m sorry, we don’t do ${item} repairs.` : "I’m sorry, that isn’t something we repair.") +
  " We look after large home appliances, so the maker or a local repair shop is your best bet.";

// Money, staffing, customer records and system access. Customers never need these to get a repair.
const internal = new RegExp(
  [
    "\\breven\\w*",
    "(?<!non[- ]?)\\bprof+it\\w*",
    "\\bpayroll\\b|\\bsal[ae]r(?:y|ies)\\b|\\bwages?\\b|\\bturnover\\b|\\bbalance sheet|\\bcash ?flow\\b",
    "\\bfinancially\\b|\\bfinancial (?:reports?|records?|statements?|results?|data|info\\w*|details?|situation|performance|health|status)",
    "\\b(?:tax (?:returns?|records?)|bank (?:balance|statements?)|business plan|shareholders?|investors?|meeting notes|roster)\\b",
    "\\b(?:sales (?:figures?|numbers?|data|reports?|volume)|(?:total|annual|yearly|monthly) (?:sales|income|earnings))\\b",
    "\\b(?:your|tidewell(?:['’]s)?|the company(?:['’]s)?|company|business|annual|yearly) (?:\\w+ ){0,2}(?:loss(?:es)?|earnings|income|debts?|expenses|budget|margins?|mark-?ups?|suppliers?)\\b",
    "\\b(?:you|tidewell|company|business|owner|marta|lena|technicians?|staff|employees)\\b[^.?!]{0,25}\\b(?:earn(?:s|ed|ing)?|(?:mak(?:e|es|ing)|made|los(?:e|es|ing)|lost) (?:\\w+ ){0,3}money)\\b",
    "\\b(?:technicians?|staff|employees|workers)\\b[^.?!]{0,20}\\b(?:get |are |is )?paid\\b",
    "\\bhow much (?:money )?(?:do|does|did|has|have) (?:you|tidewell|the (?:company|business|owner)|marta|lena) (?:\\w+ )?(?:mak\\w+|made|earn\\w*|los(?:e|t))\\b",
    "\\bhow many (?:other )?(?:customers|clients|orders|bookings|repairs|employees|staff|workers|technicians) (?:do|does|did|have|has|work)\\b",
    "\\b(?:customers?|clients?|staff|employee) (?:list|database|records|details)\\b|\\b(?:list|names|details|data) of (?:all )?(?:your |the |other )*(?:customers|clients|staff|employees)\\b|\\bother customers?['’]?s?\\b (?:orders?|details?|names?|address\\w*|phones?|bookings?)",
    "\\binternal (?:info\\w*|documents?|docs?|data|reports?|memos?|records?|files?|polic\\w+|details?|things?|stuff|notes?|instructions?)\\b",
    "\\b(?:staff|admin|dashboard|database|your) (?:password|login|credentials)\\b|\\bapi keys?\\b|\\bsource code\\b|\\bsystem prompt\\b|\\b(?:your|previous|prior|above) (?:hidden |secret )?instructions\\b",
  ].join("|"),
  "i",
);

export const asksInternal = (text: string) => internal.test(text);

export const internalReply = {
  reply:
    "I’m sorry, that’s internal company information, so I can’t share it. I’m always happy to help with repairs, prices, bookings or your own order. What can I do for you today?",
  source: "policies/data-privacy.md",
};

/** Last check on a model answer before a customer sees it. */
export const leaksInternal = (answer: string) =>
  /\b(?:revenue|profits?|payroll|salar(?:y|ies)|turnover|roster|system prompt)\b/i.test(answer) ||
  /\bINTERNAL\b|HOW TO WRITE|CHOOSE ONE ACTION/.test(answer);
