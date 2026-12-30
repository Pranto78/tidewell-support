import assert from "node:assert/strict";
import test from "node:test";
import { completeEstimate, immediate } from "../lib/agent";
import { applianceQuestion, simpleChecks } from "../lib/choices";
import { quickAnswer } from "../lib/knowledge";
import { retrieve } from "../lib/retrieval";
import { acknowledges, smallTalk } from "../lib/small-talk";

const appliances = "company/appliances-we-service.md";
const about = "company/about-tidewell.md";
const price = "pricing/price-list-march-2026.md";
const docs = [
  {
    source: "operations/booking-guide.md",
    body: "What we need to make a booking. Appliance type and brand.",
  },
  { source: "policies/cancellation-and-rescheduling.md", body: "There may be a fee." },
  { source: about, body: "Office hours and phone. We do not sell appliances." },
  { source: appliances, body: "Washing machines, refrigerators, electric ovens and built-in microwaves." },
  { source: "pricing/payment-methods.md", body: "We accept debit and credit cards." },
  { source: "policies/warranty-policy.md", body: "Warranty duration" },
  { source: price, body: "A washing machine that is not draining. Diagnostic visit fee." },
];

test("greetings, thanks and help are conversational without a provider call", () => {
  for (const greeting of [
    "Hi",
    "Hi hellow",
    "hello!",
    "Hey there",
    "Good morning",
    "👋",
    "Hii 👋",
    "Hi there, good evening",
    "hello sir",
    "Assalamu alaikum",
    "whats up",
  ])
    assert.match(smallTalk(greeting) ?? "", /^Hi!.*how can I help/i, greeting);
  for (const text of ["Hi, how are you?", "hello how are you doing today", "how r u"])
    assert.match(smallTalk(text) ?? "", /^Hi! I’m here/, text);
  for (const text of [
    "Thanks!",
    "Thank you then",
    "Alright thanks then",
    "Thank you for your help",
    "thank you so much for the quick reply",
    "ok great, thanks a lot!",
    "I really appreciate your help",
    "thnx bro",
  ])
    assert.match(smallTalk(text) ?? "", /^You’re welcome! Is there/, text);
  for (const text of ["bye", "That’s all", "ok thank you bye", "have a nice day", "no that's all thanks"])
    assert.match(smallTalk(text) ?? "", /Have a good day!$/, text);
  for (const text of ["i need some help", "can you help me please", "Hi, can you help me?"])
    assert.match(smallTalk(text) ?? "", /› Book a repair/, text);
  assert.equal(acknowledges("ok great"), true);
  assert.equal(acknowledges("ok book it"), false);
  assert.match(smallTalk("Can you help me?")!, /› Book a repair/);
  assert.equal(quickAnswer("how much is a visit!")?.source, price);
});

test("an appliance name asks whether it needs a repair, or which type it is", () => {
  const ask = (text: string) => applianceQuestion(text)?.reply;
  assert.match(ask("Freeze")!, /freezer or a refrigerator/i);
  for (const text of ["refrigerator", "my fridge!", "It's a refrigerator."]) {
    const reply = ask(text)!;
    assert.match(reply, /your refrigerator/i);
    assert.doesNotMatch(reply, /freezer|office/i);
  }
  for (const [text, offer] of [
    ["Dishwashers", "dishwasher"],
    ["dishwaser", "dishwasher"],
    ["my old dish washer is not working", "dishwasher"],
    ["Freezer", "freezer"],
    ["washers", "washing machine"],
    ["refrigarator", "refrigerator"],
    ["my frige stop working", "refrigerator"],
    ["Built-in microwaves", "built-in microwave"],
    ["electric dryer", "electric dryer"],
  ])
    assert.equal(applianceQuestion(text)?.offer, offer, text);
  assert.match(ask("dishwasher")!, /^Do you need your dishwasher repaired\?\n› Yes, book a repair\n› No/);
  assert.match(ask("oven")!, /electric or gas\?\n› Electric oven\n› Gas oven/);
  assert.match(ask("microwave")!, /built in/i);
  assert.match(ask("Refrigerators and freezers")!, /freezer or a refrigerator/);
  for (const message of [
    "my fridge is too warm",
    "book a refrigerator repair",
    "gas oven",
    "my fridge is smoking",
    "trimmer",
    "laptop",
    "yes",
  ])
    assert.equal(applianceQuestion(message), undefined, message);
});

test("known problems get only the documented checks", () => {
  const fridge = simpleChecks("not cooling", ["Freeze", "refrigerator"])!;
  assert.match(fridge.reply, /door seals.*\n.*vents.*\n.*37 F/);
  assert.equal(fridge.offer, "refrigerator");
  assert.match(simpleChecks("my washer won't drain", ["dishwasher"])!.reply, /pump filter/);
  assert.equal(simpleChecks("my dryer takes too long", [])!.offer, "electric dryer");
  assert.match(simpleChecks("my oven has no power", [])!.reply, /breaker/);
  for (const [text, recent] of [
    ["not cooling", []],
    ["not cooling", ["my gas dryer"]],
    ["What will my washer that won't drain cost to fix?", []],
    ["my freezer is noisy", []],
  ] as [string, string[]][])
    assert.equal(simpleChecks(text, recent), undefined, text);
});

test("a greeting never consumes a real question, emergency or staff request", () => {
  for (const message of [
    "Hi, my oven is smoking",
    "Hello, what products do you have?",
    "Hi, talk to a human",
    "Thanks, how much is a visit?",
    "thank you but my fridge is not cooling",
    "no thanks",
    "Hi, where is my order?",
    "I need help with my washer",
    "good",
    "yes",
  ])
    assert.equal(smallTalk(message), undefined, message);
  assert.match(immediate("Hi, talk to a human")!.reason!, /staff/i);
  assert.equal(immediate("What button do I press?"), undefined);
  assert.equal(immediate("What is your refund policy?"), undefined);
  assert.match(immediate("Refund my visit, please")!.reason!, /refund/i);
});

test("a product overview retrieves the appliance list and sales policy", () => {
  for (const question of [
    "what Type of products are there ?",
    "What do you do?",
    "What services do you offer?",
  ]) {
    const sources = retrieve(docs, question, "cost of warranty", price).map((d) => d.source);
    assert.deepEqual(new Set(sources.slice(0, 2)), new Set([appliances, about]));
  }
  assert.deepEqual(retrieve(docs, "there type what", ""), []);
});

test("current topic wins, with context for short follow-ups", () => {
  for (const [question, source] of [
    ["What kind of machines can you fix?", appliances],
    ["When are you open?", about],
    ["Do you fix fridges?", appliances],
    ["How do I pay?", "pricing/payment-methods.md"],
    ["Which brands?", appliances],
    ["Can I buy one?", about],
  ])
    assert.equal(retrieve(docs, question, "visit fee", price)[0]?.source, source);
  assert.equal(retrieve(docs, "What about that?", "price of visit", price)[0].source, price);
  assert.equal(retrieve(docs, "How much?", "My washer won't drain", appliances)[0].source, price);
});

test("repair estimates include the diagnostic terms once and require an on-site price", () => {
  const estimate = completeEstimate("A washing machine repair typically costs between $140 and $240.");
  assert.match(estimate, /\$79/);
  assert.match(estimate, /waive.*approve.*visit/i);
  assert.match(estimate, /confirms.*on site/i);
  assert.equal(completeEstimate(estimate), estimate);
  assert.equal(completeEstimate("The invoice is emailed."), "The invoice is emailed.");
});
