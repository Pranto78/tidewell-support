// Reviewed fallback answers for provider outages and zone-specific visit price cards.
const waived = "The $79 is waived if you approve the repair during the visit.";
const priceSource = "pricing/price-list-march-2026.md";

export function visitPrice(travel = "$25 in Pinecrest, Old Harbor and Fenwick. None in our other areas") {
  return {
    reply: ["Here’s what a visit costs.", "Diagnostic visit · $79", "Travel fee · " + travel, waived].join(
      "\n",
    ),
    source: priceSource,
  };
}

const topics = [
  { question: /^how much is a visit$/, ...visitPrice() },
  {
    question:
      /^(?:(?:do|can|will|could) (?:you|your (?:technicians|team)) (?:do|work|visit|come(?: out)?|offer|make)(?: (?:repairs|visits|appointments|call[ -]?outs))? |(?:what|how) about |are you available )?(?:on |at |over )?(?:the )?(?:weekend|saturdays?|sundays?)(?: (?:visit|repair|appointment|slot|morning|afternoon|evening)s?)?$/,
    source: "operations/booking-guide.md",
    reply:
      "We visit on Saturdays from 8 am to noon or noon to 4 pm, subject to availability. We don’t visit on Sundays.",
  },
  {
    question:
      /^(?:(?:are you open|can i call|is (?:your|the) office open) (?:on |at )?(?:the )?(?:weekends?|saturdays?|sundays?)|(?:what are (?:your )?)?(?:weekend|saturday|sunday) (?:office |opening )?hours)$/,
    source: "company/about-tidewell.md",
    reply: "The office is open on Saturdays from 9 am to 2 pm. We’re closed on Sundays and holidays.",
  },
  {
    question:
      /\bwhat (?:details |information )?(?:do (?:i|you) |i |you )?need (?:to |for ).*\bbook(?:ing)?\b|\bbooking requirements\b/,
    source: "operations/booking-guide.md",
    reply:
      "To book, you’ll need your full name, phone number and address including your neighbourhood. Please also include the appliance type, brand and a short description of the fault.",
  },
  {
    question:
      /^(?:(?:what(?:['’]s| is)|explain|tell me about) )?(?:the |your )?refund policy$|^how do refunds work$/,
    source: "policies/refund-policy.md",
    reply:
      "If the same fault returns within 14 days of a completed repair, you can ask for a refund. Diagnostic fees, travel fees and same-day surcharges are excluded. A manager must review amounts over $150.",
  },
  {
    question: /^what does the warranty cover$/,
    source: "policies/warranty-policy.md",
    reply:
      "Here’s what our warranty covers.\nLabour · 90 days\nParts we install · 12 months\nIf the same fault returns and qualifies, the visit is free.",
  },
  {
    question:
      /^(?:what about |which |what |all )?(?:the )?brands?(?: do you (?:repair|fix|service|cover|support))?$|^do you (?:repair|fix) all brands$/,
    source: "company/appliances-we-service.md",
    reply:
      "We repair all mainstream brands.\nThe two exceptions are Vellmar and Osterby, which need factory certification.",
  },
  {
    question:
      /^when can i call$|^(?:what are |when are )?(?:your |the )?(?:opening|office|business|working) hours$|^when are you open$|^what time do you (?:open|close)$/,
    source: "company/about-tidewell.md",
    reply:
      "Here are our office hours.\nMonday to Friday · 8 am to 6 pm\nSaturday · 9 am to 2 pm\nSunday and holidays · Closed",
  },
];

export function quickAnswer(text: string) {
  const question = text
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\bweek[ -]?ends?\b/g, "weekend")
    .replace(/[?!. ]+$/, "");
  const topic = topics.find((t) => t.question.test(question));
  return topic && { reply: topic.reply, source: topic.source };
}
