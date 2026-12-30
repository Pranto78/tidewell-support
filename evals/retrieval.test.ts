import assert from "node:assert/strict";
import test from "node:test";
import { appliancePrompt, completeEstimate, immediate, quickAnswer, smallTalk } from "../lib/agent";
import { retrieve } from "../lib/retrieval";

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
  for (const greeting of ["Hi", "Hi hellow", "hello!", "Hey there", "Good morning", "👋", "Hii 👋"])
    assert.match(smallTalk(greeting)!, /^Hi!.*how can I help/i);
  assert.match(smallTalk("Thanks!")!, /welcome/i);
  assert.match(smallTalk("Can you help me?")!, /booking/i);
  assert.equal(quickAnswer("how much is a visit!")?.source, price);
});

test("appliance selections move on to the symptom or necessary type", () => {
  assert.match(appliancePrompt("Freeze")!, /freezer or a refrigerator/i);
  for (const text of ["refrigerator", "my fridge!", "It's a refrigerator."]) {
    const reply = appliancePrompt(text)!;
    assert.match(reply, /your refrigerator/i);
    assert.doesNotMatch(reply, /freezer|office/i);
  }
  assert.match(appliancePrompt("Freezer")!, /your freezer/i);
  assert.match(appliancePrompt("washer")!, /washing machine/i);
  assert.match(appliancePrompt("oven")!, /electric or gas/i);
  assert.match(appliancePrompt("microwave")!, /built in/i);
  for (const message of [
    "my fridge is too warm",
    "book a refrigerator repair",
    "gas oven",
    "my fridge is smoking",
  ])
    assert.equal(appliancePrompt(message), undefined);
});

test("a greeting never consumes a real question, emergency or staff request", () => {
  for (const message of [
    "Hi, my oven is smoking",
    "Hello, what products do you have?",
    "Hi, talk to a human",
  ])
    assert.equal(smallTalk(message), undefined);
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
