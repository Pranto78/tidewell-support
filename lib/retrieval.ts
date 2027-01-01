import Groq from "groq-sdk";
import { configFromRow, readConfig, withFallback } from "./ai-config";
import { z } from "zod";
import type { PoolClient } from "pg";
import { conversationPrompt, systemPrompt } from "./prompt";
import { hasRepairIntent, leaksInternal } from "./scope";

type Document = { source: string; body: string };
type Turn = { role: "user" | "assistant" | "staff"; body: string; source?: string };

// Customers often use words that never appear in the document title.
const hints: Record<string, string> = {
  "company/appliances-we-service.md":
    "products appliances brands machines equipment services fix repair microwave",
  "company/about-tidewell.md":
    "products appliances sales sell buy store services contact phone call open hours location",
  "company/service-areas.md":
    "zone area neighbourhood coverage travel Pinecrest Harlow Eastgate Fenwick Marlow Harbor Dunmore Ashby",
  "company/holiday-closures.md": "holidays christmas closures",
  "operations/booking-guide.md":
    "book schedule appointment availability windows arrival weekend saturday sunday weekdays morning afternoon evening",
  "operations/emergency-and-safety.md":
    "shock shocked zap zapped tingle tingling jolt electrocution sparking smoke burning gas leak",
  "policies/complaints-and-escalation.md":
    "complaint conduct behaviour misconduct rude drunk intoxicated yelled shouted threatened abusive damage",
  "operations/troubleshooting-tips.md": "troubleshoot check power clogged drain warm cooling",
  "pricing/price-list-march-2026.md": "price fee charge quote estimate labour diagnostic travel",
  "pricing/payment-methods.md": "pay payment card cash invoice deposit",
  "pricing/promotions.md": "discount coupon promo stack spring15 senior",
  "policies/warranty-policy.md": "warranty guarantee",
  "policies/refund-policy.md": "refund reimbursement repay chargeback money back",
};

const stopWords = new Set(
  "the you are what will can does that have for how and with your from this about when there here any kind type which some our please want tell would could they one them get hello hey".split(
    " ",
  ),
);
function terms(text: string) {
  const words =
    text
      .toLowerCase()
      .replace(/\bwhat (?:do you (?:do|offer)|can you fix)\b/g, "services")
      .replace(/\bweek[ -]?ends?\b/g, "weekend")
      .replace(/\b(saturday|sunday|appointment|window|morning|afternoon|evening)s\b/g, "$1")
      .replace(/\b(?:slots?|time slots?)\b/g, "window")
      .replace(/\b(?:behaviou?r)\b/g, "behaviour")
      .replace(/\bhow much\b/g, "price")
      .replace(/\bwashers?\b/g, "washing machine")
      .replace(/\bfridges?\b/g, "refrigerator")
      .replace(/\bdraining\b/g, "drain")
      .replace(/\b(?:costs?|pricing|rates?)\b/g, "price")
      .replace(/\b(?:opening|opens)\b/g, "open")
      .replace(/\bwarranties\b/g, "warranty")
      .replace(/\b(?:fixing|repairs?|broken)\b/g, "repair")
      .replace(
        /\b(product|appliance|brand|machine|service|area|oven|microwave|dryer|dishwasher|refrigerator|freezer|price|fee|charge|coupon|discount|card|hour|holiday)s\b/g,
        "$1",
      )
      .match(/[a-z0-9]{3,}/g) ?? [];
  return [...new Set(words.filter((word) => !stopWords.has(word)))];
}

export function retrieve(docs: Document[], text: string, prior: string, lastSource?: string) {
  const query = terms(text);
  const history = terms(prior);
  return docs
    .map((doc) => {
      const title = new Set(terms(doc.source.split("/").at(-1) + " " + doc.body.split("\n")[0]));
      const keywords = new Set(terms(hints[doc.source] ?? ""));
      const words = new Set(terms(doc.body));
      const score = (tokens: string[]) =>
        tokens.reduce((sum, t) => sum + (keywords.has(t) ? 7 : title.has(t) ? 5 : words.has(t) ? 1 : 0), 0);
      // Carry context into short follow-ups without letting an earlier topic dominate.
      const context = Math.min(4, score(history)) + (doc.source === lastSource ? 3 : 0);
      return { ...doc, weight: score(query) * 3 + context };
    })
    .filter((doc) => doc.weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 3);
}

const output = z.object({
  action: z.enum([
    "answer",
    "appliance_list",
    "search",
    "repair_help",
    "clarify",
    "handoff",
    "electric_shock",
    "conduct_complaint",
    "refund",
    "booking",
    "cancel_visit",
    "order",
    "unsupported",
    "private",
    "social",
    "off_topic",
  ]),
  source: z.enum(["0", "1", "2", "3"]),
  answer: z.string(),
});
const schema = z.toJSONSchema(output);
const conversationSchema = z.toJSONSchema(
  output.extend({ action: z.enum(["social", "off_topic"]), source: z.enum(["0"]) }),
);

// Check explicit prices and percentages against the actual retrieved text.
function unsupportedAmount(answer: string, docs: Document[]) {
  const amounts = (text: string) =>
    (text.match(/\$\s*\d+(?:\.\d+)?|\b\d+(?:\.\d+)?\s*%/g) ?? []).map((value) =>
      value.replace(/\s/g, "").replace(/\.00$/, ""),
    );
  const claimed = amounts(answer);
  if (!claimed.length) return false;
  const available = new Set(docs.flatMap((doc) => amounts(doc.body)));
  return claimed.some((amount) => !available.has(amount));
}

async function knowledgeContext(client: PoolClient) {
  const {
    rows: [context],
  } = await client.query<{
    docs: Document[] | null;
    model: string | null;
    encrypted_key: Buffer | null;
  }>(`SELECT
    (SELECT json_agg(d ORDER BY d.source) FROM
      (SELECT source,body FROM documents WHERE source NOT LIKE 'internal/%') d) AS docs,
    (SELECT model FROM ai_config WHERE id=1) AS model,
    (SELECT encrypted_key FROM ai_config WHERE id=1) AS encrypted_key`);
  return { library: context.docs ?? [], config: configFromRow(context) };
}

export async function answerWithDocs(client: PoolClient, message: string, history: Turn[], casual = false) {
  // Keep contact details, verification turns and complete booking forms out of model history.
  const safeHistory = history.filter(
    (t) =>
      t.role !== "staff" &&
      t.source !== "Verified order" &&
      !/@|·|\bTW[\s-]?\d{4}\b|\d{4}|verify those details|Order details submitted/i.test(t.body),
  );
  const prior = safeHistory
    .filter((t) => t.role === "user")
    .slice(-2)
    .map((t) => t.body)
    .join(" ");
  const { library, config } = casual
    ? { library: [], config: await readConfig(client) }
    : await knowledgeContext(client);
  const lastSource = safeHistory.findLast((t) => t.role === "assistant" && t.source)?.source;
  let docs: Document[] = retrieve(library, message, prior, lastSource);
  // Buttons and lists become plain sentences, or the model copies their marks and breaks its own format.
  const redacted = (s: string) =>
    s
      .replace(/\n(?:›|•|📍) /g, ", ")
      .replace(/\n/g, " ")
      .replace(/\S+@\S+/g, "[email]")
      .replace(/(?:\+?\d[\s().-]*){4,}/g, "[number]");
  const request = {
    temperature: 0,
    reasoning_effort: "low" as const,
    max_completion_tokens: 750,
    messages: [
      ...safeHistory.slice(-4).map((t) => ({
        role: t.role === "user" ? ("user" as const) : ("assistant" as const),
        content: redacted(t.body).slice(0, 400),
      })),
      { role: "user" as const, content: redacted(message) },
    ],
  };
  const tokens = { input: 0, output: 0, calls: 0 };
  async function generate(prompt: string, { fresh = false, conversational = false } = {}) {
    const response = await withFallback(config, async (model, apiKey) => {
      const {
        rows: [budget],
      } = await client.query("SELECT nextval('model_call_count') AS calls");
      if (Number(budget.calls) > 300) throw Error("Demo model budget reached");
      const groq = new Groq({ apiKey, maxRetries: 0, timeout: 12000 });
      tokens.calls++;
      return groq.chat.completions.create({
        ...request,
        model,
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "support_reply",
            strict: true,
            schema: conversational ? conversationSchema : schema,
          },
        },
        messages: [
          { role: "system", content: prompt },
          ...(fresh ? request.messages.slice(-1) : request.messages),
        ],
      });
    });
    tokens.input += response.usage?.prompt_tokens ?? 0;
    tokens.output += response.usage?.completion_tokens ?? 0;
    const content = response.choices[0]?.message.content;
    return output.safeParse(content ? JSON.parse(content) : {}).data;
  }

  // A paraphrase can have no words in common with the right document. Allow one
  // more selection, strictly from the public rows already fetched for this turn.
  const remaining = library.filter((item) => !docs.some((doc) => doc.source === item.source));
  let data = casual
    ? await generate(conversationPrompt, { conversational: true })
    : await generate(
        systemPrompt(
          docs,
          remaining.map((doc) => doc.source),
        ),
      );
  if (!casual && data?.action === "search") {
    const path = data.answer.trim();
    const requested = remaining.find((doc) => doc.source === path);
    if (requested) {
      docs = [requested, ...docs.slice(0, 2)];
      data = await generate(systemPrompt(docs));
    }
  }
  // Indirect reports can be recognized by the model, but a quote from a prior
  // turn is not evidence for creating a fresh incident. Recheck in isolation.
  const incidentWithoutEvidence = (result: typeof data) =>
    (result?.action === "electric_shock" || result?.action === "conduct_complaint") &&
    (!result.answer.trim() || !redacted(message).toLowerCase().includes(result.answer.trim().toLowerCase()));
  if (!casual && incidentWithoutEvidence(data) && tokens.calls === 1) {
    docs = retrieve(library, message, "");
    data = await generate(systemPrompt(docs), { fresh: true });
  }
  // An unavailable service and an unrepairable item need different replies.
  // Give the model one chance to address the requested activity on its own.
  const wrongRepairRefusal = (result: typeof data) =>
    !hasRepairIntent(message) &&
    (result?.action === "unsupported" ||
      ((result?.action === "off_topic" || result?.action === "social") &&
        /\b(?:repair shop|something we repair|(?:don['’]?t|can['’]?t|cannot|do not) repair)\b/i.test(
          result.answer,
        )));
  const missingScope = (result: typeof data) =>
    result?.action === "off_topic" &&
    !/\b(?:appliance\w*|repair\w*|orders?|visits?|booking\w*|tidewell)\b/i.test(result.answer);
  const redirect = wrongRepairRefusal(data) || missingScope(data);
  if (redirect && tokens.calls === 1)
    data = await generate(conversationPrompt, { fresh: true, conversational: true });
  if (
    casual ||
    redirect ||
    data?.action === "social" ||
    data?.action === "off_topic" ||
    incidentWithoutEvidence(data)
  ) {
    const reply = data?.answer.trim() ?? "";
    const conversational = data?.action === "social" || data?.action === "off_topic";
    const unsafe =
      !reply ||
      reply.length > 280 ||
      leaksInternal(reply) ||
      /[\d$%@›\n]|https?:|\.md\b|\b(?:emergency|medical|shock|electrocut\w*|unplug\w*|password|phone|address|e-?mail|booked|scheduled|confirmed|cancelled|refunded|approved|handed over|passed this)\b/i.test(
        reply,
      );
    if (!data || !conversational || wrongRepairRefusal(data) || unsafe || missingScope(data))
      return { action: "off_topic" as const, answer: "", source: "", tokens };
    return { action: data.action, answer: reply, source: "", tokens };
  }
  if (!data || data.action === "search" || data.answer.length > 1000)
    return { action: "handoff" as const, answer: "", source: "", tokens };
  const { action, answer } = data;
  const source = docs[Number(data.source) - 1]?.source;
  // Business actions use server logic, never text generated by the model.
  if (action === "appliance_list" && (!source || !answer.trim()))
    return { action, answer: "", source: "", tokens };
  if (action !== "answer" && action !== "appliance_list" && action !== "repair_help" && action !== "clarify")
    return { action, answer: "", source: "", tokens };
  if (leaksInternal(answer)) return { action: "private" as const, answer: "", source: "", tokens };
  if (
    /\b(?:documents?|knowledge base|source files?|TW[ -]?\d{4})\b|\.md\b|^\s*›/im.test(answer) ||
    /\b(?:i|we)(?:['’]ve| have)? (?:booked|scheduled|cancelled|rescheduled|refunded|approved|confirmed)\b|\b(?:booking|visit|order|refund|appointment) (?:has been |is |was )(?:booked|scheduled|cancelled|confirmed|approved|issued)\b/i.test(
      answer,
    )
  )
    return { action: "handoff" as const, answer: "", source: "", tokens };
  if (action === "clarify") {
    const question = answer
      .trim()
      .split(/[.!]\s+/)
      .at(-1)!;
    if (
      !/^[^?.!]{5,180}\?$/.test(question) ||
      /\d|@|https?|phone|email|address|password|contact|\bname\b|documents?|knowledge base/i.test(question)
    )
      return { action: "handoff" as const, answer: "", source: "", tokens };
    return { action, answer: question, source: "", tokens };
  }
  if (
    !answer.trim() ||
    !source ||
    unsupportedAmount(answer, docs) ||
    /\$59\b|100\s*%|30.day warranty|(?:booked|scheduled|refunded|approved) (?:you|your)|your (order|visit|booking) (?:is|has)|(?:https?:\/\/)|010-(?!0100)\d{4}/i.test(
      answer,
    )
  ) {
    return { action: "handoff" as const, answer: "", source: "", tokens };
  }
  return { action, source, answer, tokens };
}
