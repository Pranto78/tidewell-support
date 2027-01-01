import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { Pool } from "pg";
import { immediate, runTurn, type Input } from "../lib/agent";
import { openChat, type Message } from "../lib/chats";
import { applianceButtons, choiceMessage, withApplianceChoices } from "../lib/choices";
import { quickAnswer } from "../lib/knowledge";
import { retrieve } from "../lib/retrieval";

// This test file runs in its own Node test process.
delete process.env.GROQ_API_KEY;

const guide = "operations/booking-guide.md";
const safety = "operations/emergency-and-safety.md";
const complaints = "policies/complaints-and-escalation.md";
const appliances = "company/appliances-we-service.md";
const parts = "operations/parts-and-ordering.md";
const price = "pricing/price-list-march-2026.md";
const docs = [
  { source: guide, body: "Saturday has morning and afternoon windows only." },
  { source: safety, body: "Electric shock" },
  { source: complaints, body: "Complaints" },
  { source: appliances, body: "We repair washing machines and refrigerators." },
  { source: parts, body: "Ordered components arrive in 3 to 7 business days." },
  { source: price, body: "The diagnostic visit costs $79." },
];

// Capture the real prompts and return a scripted provider response. No API calls.
function model(t: TestContext, ...results: { action: string; answer: string; source?: string }[]) {
  process.env.GROQ_API_KEY = "offline-test";
  const prompts: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const result = results[prompts.length];
    prompts.push(
      JSON.parse(String(init.body))
        .messages.map((m: { content: string }) => m.content)
        .join("\n"),
    );
    const content = JSON.stringify({ source: "0", ...result });
    return Response.json({
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 12, completion_tokens: 5 },
    });
  });
  return prompts;
}

// Exercise the full reply including the text appended after a handoff is recorded.
function conversation(mockModel = false) {
  const messages: Message[] = [];
  const handoffs: string[] = [];
  const chat = { id: "test", state: {}, booked: false };
  let modelCalls = 0;
  let visits = 0;
  const client = {
    async query(sql: string, args: string[]) {
      if (sql.includes("INSERT INTO conversations") || sql.startsWith("SELECT id,state,"))
        return { rows: [chat] };
      if (sql.includes("SELECT role,body,source")) return { rows: messages.toReversed() };
      if (sql.includes("SELECT id,role,body,source"))
        return { rows: messages.map((item, i) => ({ ...item, id: String(i + 1) })) };
      if (sql.includes("INSERT INTO handoffs")) handoffs.push(args[1]);
      if (sql.includes("SELECT body FROM documents")) return { rows: [{ body: "## Zone A\n- Eastgate" }] };
      if (sql.includes("AS number")) return { rows: [{ number: 2001 }] };
      if (sql.includes("INSERT INTO visits")) {
        visits++;
        chat.booked = true;
        return { rowCount: 1 };
      }
      if (sql.includes("INSERT INTO request_limits")) return { rowCount: 1 };
      if (sql.includes("FROM orders") && sql.includes("last_four"))
        return { rows: args[0] === "TW-1001" && args[1] === "6789" ? [{ status: "completed" }] : [] };
      if (sql.includes("json_agg")) return { rows: [{ docs }] };
      if (sql.includes("model_call_count")) {
        modelCalls++;
        if (!mockModel) throw Error("Unexpected model request");
        return { rows: [{ calls: modelCalls }] };
      }
      if (sql.includes("INSERT INTO messages")) {
        messages.push({ role: "user", body: args[1] }, { role: "assistant", body: args[2], source: args[3] });
        chat.state = JSON.parse(args[6]);
        if (args[7]) Object.assign(chat.state, { draftMessageId: String(messages.length) });
        return { rows: [{ title: args[1] }] };
      }
      return { rows: [] };
    },
    release() {},
  };
  const pool = { connect: async () => client, query: client.query } as unknown as Pool;
  return {
    reopen: () => openChat(pool, "browser", chat.id),
    ask: (input: string | Input) =>
      runTurn(pool, typeof input === "string" ? { message: input } : input, "browser", chat.id),
    handoffs,
    calls: () => modelCalls,
    visits: () => visits,
  };
}

test("a zap or tingle gets immediate safety guidance and an electrical handoff", async () => {
  for (const text of [
    "I got a zap when I touched the dryer",
    "I got an electric tingle from my oven door this morning",
    "My washer keeps shocking me",
    "I got shocked",
    "It keeps zapping me",
    "Shock from my fridge",
    "My fingers tingle when I touch it",
    "The fridge zapped me. It has no power.",
  ]) {
    const chat = conversation();
    const { reply, source } = await chat.ask(text);
    assert.equal(source, safety, text);
    assert.match(reply, /medical help.*911/i);
    assert.match(reply, /don’t touch.*unplugged/i);
    assert.match(reply, /passed this to the office/i);
    assert.doesNotMatch(reply, /try another socket|callback|question for our repair team/i);
    assert.deepEqual(chat.handoffs, ["Electrical injury"]);
    const followUp = await chat.ask("Now my dryer has no power");
    assert.doesNotMatch(followUp.reply, /breaker|socket|try these/i);
    assert.equal(chat.handoffs.length, 1);
    assert.equal(chat.calls(), 0);
  }
  assert.equal(immediate("I was shocked by the price of my oven repair"), undefined);
  assert.equal(immediate("Can you replace my washer shock absorbers?"), undefined);
});

test("during an outage reviewed weekend hours are available and booking still works", async () => {
  const chat = conversation();
  for (const message of ["Do you do weekends?", "Hi, do you work on week-ends?", "What about Sundays?"]) {
    const { reply, source } = await chat.ask(message);
    assert.equal(source, guide);
    assert.match(reply, /saturdays.*8 am.*noon.*4 pm.*sundays/i);
    assert.doesNotMatch(reply, /passed this|booked|guaranteed/i);
  }
  assert.match((await chat.ask("Can I call on Saturdays?")).reply, /9 am to 2 pm/i);
  const booking = await chat.ask("Book a washer repair on Saturday 5 December");
  assert.equal(booking.draft?.appliance, "washing machine");
  assert.equal(booking.draft?.day, "2026-12-05");
  assert.match(booking.reply, /nothing is reserved/i);
  assert.equal(quickAnswer("How much does a weekend visit cost?"), undefined);
  assert.deepEqual(chat.handoffs, []);
  assert.equal(chat.calls(), 0);
});

test("technician misconduct gets an acknowledgement and a specific staff record", async () => {
  for (const text of [
    "Your technician was drunk and shouted at my wife",
    "Your tech yelled at me",
    "I was insulted by the repair guy",
  ]) {
    const chat = conversation();
    const { reply, source } = await chat.ask(text);
    assert.equal(source, complaints);
    assert.match(reply, /sorry/i);
    assert.match(reply, /report about the technician/i);
    assert.match(reply, /office.*one business day/i);
    assert.doesNotMatch(reply, /question for|callback/i);
    assert.deepEqual(chat.handoffs, ["Complaint about technician conduct"]);
    assert.equal(chat.calls(), 0);
  }
});

test("an incomplete fault report gets a clarifying question even offline", async () => {
  const chat = conversation();
  assert.match((await chat.ask("It's broken")).reply, /which appliance/i);
  assert.deepEqual(chat.handoffs, []);
  assert.equal(chat.calls(), 0);
});

test("informal language retrieves the relevant policy even after a topic change", () => {
  for (const [query, expected] of [
    ["Do you do weekends?", guide],
    ["Any slots on Saturdays?", guide],
    ["I felt a zap", safety],
    ["He was drunk and yelled", complaints],
  ])
    assert.equal(retrieve(docs, query, "dryer", appliances)[0]?.source, expected, query);
});

test("model classifications use reviewed replies and never forward invented text", async (t) => {
  model(
    t,
    { action: "conduct_complaint", answer: "made me feel intimidated" },
    { action: "electric_shock", answer: "current ran up my arm" },
    { action: "handoff", answer: "Invented advice" },
  );
  for (const [message, reason] of [
    ["The person who came made me feel intimidated", "Complaint about technician conduct"],
    ["A current ran up my arm from the oven", "Electrical injury"],
    ["Something unexpected happened yesterday", "Unanswered question"],
  ]) {
    const chat = conversation(true);
    const { reply } = await chat.ask(message);
    assert.equal(chat.calls(), 1);
    assert.deepEqual(chat.handoffs, [reason]);
    assert.doesNotMatch(
      reply,
      /invented|made me feel intimidated|current ran up my arm|question for our repair team/i,
    );
  }
});

test("changing topic after an incident does not replay it or restart the welcome menu", async (t) => {
  const casual = "Hey, I’m here! How’s your day going?";
  const aside = "Sounds like a good time for a break. I’m here if you need help with an appliance.";
  const prompts = model(t, { action: "social", answer: casual }, { action: "off_topic", answer: aside });
  const chat = conversation(true);
  await chat.ask("The dryer zapped me");
  assert.equal((await chat.ask("what's up?")).reply, casual);
  assert.equal((await chat.ask("I AM hungry")).reply, aside);
  assert.doesNotMatch(prompts[0], /DOCUMENTS|electric_shock|zapped me|medical help/i);
  assert.doesNotMatch(prompts[1], /zapped me|medical help|Document \d operations\/emergency/i);
  assert.match(prompts[1], /How’s your day going/);
  assert.deepEqual(chat.handoffs, ["Electrical injury"]);
});

test("an invented repeat incident is rechecked using the latest message alone", async (t) => {
  const prompts = model(
    t,
    { action: "electric_shock", answer: "zapped me" },
    { action: "social", answer: "Enjoy the sunshine!" },
  );
  const chat = conversation(true);
  await chat.ask("The oven zapped me");
  const aside = await chat.ask("The sun just came out");
  assert.equal(aside.reply, "Enjoy the sunshine!");
  assert.equal(prompts.length, 2);
  assert.equal(aside.reason, undefined);
  assert.deepEqual(chat.handoffs, ["Electrical injury"]);
  const followUp = await chat.ask("Is it safe to plug it in?");
  assert.match(followUp.reply, /don’t touch/i);
  assert.equal(chat.handoffs.length, 1);
});

test("the form stays on its booking reply across a side question, reload, update and cancel", async (t) => {
  model(t, { action: "answer", answer: "Saturday has morning and afternoon windows only.", source: "1" });
  const chat = conversation(true);
  const start = await chat.ask("I need to do a book");
  assert.ok(start.showsVisit);
  const info = await chat.ask("Can you tell me the off days?");
  assert.deepEqual(info.draft, start.draft);
  assert.equal(info.showsVisit, false);
  const prompts = async () => (await chat.reopen())?.messages.filter((m) => m.showsVisit).map((m) => m.body);
  assert.deepEqual(await prompts(), [start.reply]);
  const update = await chat.ask("Book a washer repair on 5 December");
  assert.ok(update.showsVisit);
  assert.deepEqual(await prompts(), [update.reply]);
  await chat.ask("Cancel");
  assert.deepEqual(await prompts(), []);
  assert.equal(chat.visits(), 0);
});

test("ordinary FAQs use the retrieved text and keep the original visit confirmation valid", async (t) => {
  const answer = "Saturday visits run in the morning and afternoon only.";
  const prompts = model(t, { action: "answer", answer, source: "1" });
  const chat = conversation(true);
  const review = await chat.ask({
    message: "Check my dishwasher visit",
    details: {
      name: "Test Customer",
      phone: "5550101234",
      address: "12 Sample Road",
      area: "Eastgate",
      appliance: "dishwasher",
      brand: "Example",
      fault: "not draining",
      day: "2026-12-03",
      window: "08:00-12:00",
    },
  });
  assert.ok(review.draft?.confirm);
  assert.equal(chat.calls(), 0);
  const info = await chat.ask("Do you do weekends?");
  assert.equal(info.reply, answer);
  assert.equal(info.source, guide);
  assert.deepEqual(info.draft, review.draft);
  assert.equal(info.showsVisit, false);
  const reopened = await chat.reopen();
  assert.equal(reopened?.messages.find((m) => m.showsVisit)?.body, review.reply);
  assert.match(prompts[0], /Saturday has morning and afternoon/);
  assert.doesNotMatch(prompts[0], /Test Customer|5550101234|Sample Road/);
  assert.equal(chat.visits(), 0);
  const confirm = { message: "Confirm booking", confirmation: review.draft.confirm };
  assert.match((await chat.ask(confirm)).reply, /TW-2001/);
  assert.match((await chat.ask(confirm)).reply, /no matching visit/);
  assert.match((await chat.ask("Confirm booking")).reply, /already booked/);
  assert.equal(chat.visits(), 1);
  assert.equal(chat.calls(), 1);
});

test("new-chat cancellation requests start verification without offering another repair", async () => {
  for (const message of [
    "I need cancel booking repair",
    "I need to cancel a booking",
    "Can you cancel my dishwasher appointment?",
    "Please call off the repair visit",
    "Cancel my visit",
  ]) {
    const chat = conversation();
    const start = await chat.ask(message);
    assert.match(start.reply, /cancel.*order ID.*last four digits/i, message);
    assert.doesNotMatch(start.reply, /book a repair|available repair visits|passed this/i);
    assert.equal(start.draft, undefined);
    assert.match((await chat.ask("TW-1001")).reply, /last four digits/i);
    assert.match((await chat.ask("0000")).reply, /couldn’t verify/i);
    assert.doesNotMatch((await chat.ask("6789")).reply, /Yes, cancel visit|has been cancelled/i);
    assert.equal(chat.calls(), 0);
    assert.equal(chat.visits(), 0);
    assert.deepEqual(chat.handoffs, []);
  }
});

test("indirect cancellations require verification and a fee question stays informational", async (t) => {
  model(
    t,
    { action: "cancel_visit", answer: "I've cancelled it." },
    { action: "answer", source: "1", answer: "The timing of your request affects the fee." },
  );
  const chat = conversation(true);
  const start = await chat.ask("I no longer need the person coming out tomorrow.");
  assert.match(start.reply, /order ID.*last four digits/);
  assert.doesNotMatch(start.reply, /I've cancelled it/);
  const fee = await chat.ask("How much does it cost to cancel my booking?");
  assert.equal(fee.reply, "The timing of your request affects the fee.");
  assert.match((await chat.ask("Cancel")).reply, /cleared/i);
  assert.match((await chat.ask("TW-1001 6789")).reply, /completed/i);
});

test("a knowledge question preserves verification and keeps order details out of prompts", async (t) => {
  const prompts = model(t, { action: "answer", answer: "We visit on Saturday mornings.", source: "1" });
  const chat = conversation(true);
  assert.match((await chat.ask("Where is my order TW-1001?")).reply, /four digits/i);
  await chat.ask("Do you visit on Saturdays?");
  assert.doesNotMatch(prompts[0], /TW-1001|6789/);
  const verified = await chat.ask("6789");
  assert.equal(verified.source, "Verified order");
  assert.match(verified.reply, /completed/i);
  const denied = await chat.ask("TW-1001 0000");
  assert.doesNotMatch(denied.reply, /completed/i);
  assert.match(denied.reply, /verify/i);
  assert.match((await chat.ask("Refund the last payment")).reason!, /Refund/);
  assert.equal(chat.calls(), 1);
});

test("a missed topic gets one catalog lookup and a newly grounded answer", async (t) => {
  const answer = "Allow 3 to 7 business days for the component to arrive.";
  const prompts = model(t, { action: "search", answer: parts }, { action: "answer", source: "1", answer });
  const chat = conversation(true);
  const result = await chat.ask("How long until the spare shows up?");
  assert.equal(result.reply, answer);
  assert.equal(result.source, parts);
  assert.equal(prompts.length, 2);
  assert.match(prompts[0], /parts-and-ordering/);
  assert.doesNotMatch(prompts[0], /Ordered components arrive/);
  assert.match(prompts[1], /Ordered components arrive/);
  assert.deepEqual(result.tokens, { input: 24, output: 10, calls: 2 });
});

test("a model cannot load an arbitrary file, loop a search or claim it booked a visit", async (t) => {
  model(
    t,
    { action: "search", answer: "internal/technician-roster.md" },
    { action: "search", answer: parts },
    { action: "search", answer: guide },
    { action: "answer", source: "1", answer: "I've confirmed your appointment." },
  );
  const chat = conversation(true);
  for (const message of ["Any news?", "When will the spare show up?", "Do you work on Saturdays?"]) {
    const result = await chat.ask(message);
    assert.equal(result.reason, "Unanswered question");
    assert.doesNotMatch(result.reply, /confirmed|\.md/);
  }
  assert.equal(chat.calls(), 4);
  assert.equal(chat.visits(), 0);
});

test("appliance overviews and follow-up lists offer clickable choices before starting a visit", async (t) => {
  const intro = "Pick the appliance you need repaired to start a booking.";
  model(
    t,
    { action: "appliance_list", source: "1", answer: intro },
    { action: "appliance_list", source: "1", answer: "Here are those options again." },
    { action: "answer", source: "1", answer: "We repair refrigerators." },
  );
  const chat = conversation(true);
  const first = await chat.ask("Which appliances do you repair?");
  assert.equal(first.reply, intro + applianceButtons);
  assert.equal(first.draft, undefined);
  const again = await chat.ask("Give me the list please");
  assert.equal(again.reply, "Here are those options again." + applianceButtons);
  assert.equal((await chat.reopen())?.messages.at(-1)?.body, again.reply);
  const one = await chat.ask("Do you repair refrigerators?");
  assert.doesNotMatch(one.reply, /›/);
  const selection = await chat.ask(choiceMessage("Electric oven"));
  assert.equal(selection.draft?.appliance, "electric oven");
  assert.ok(selection.showsVisit);
  assert.equal(chat.visits(), 0);
});

test("plain appliance lists get buttons once, including older replies with alternative names", async (t) => {
  const prose =
    "We repair washing machines, tumble dryers (electric), dishwashers, refrigerators and freezers, electric ovens and electric cooktops, and built-in microwaves.";
  model(t, { action: "appliance_list", answer: "" }, { action: "answer", source: "1", answer: prose });
  const chat = conversation(true);
  const first = await chat.ask("what type of things ?");
  assert.ok(first.reply.endsWith(applianceButtons));
  const followUp = await chat.ask("Give me the list please");
  assert.equal(followUp.reply, prose + applianceButtons);
  assert.equal(withApplianceChoices(prose), prose + applianceButtons);
  assert.equal((await chat.reopen())?.messages.at(-1)?.body, prose + applianceButtons);
  assert.equal(withApplianceChoices("Washers and dryers"), "Washers and dryers");
});

test("a vague symptom can be clarified and lead to a repair offer without booking automatically", async (t) => {
  const prompts = model(
    t,
    { action: "clarify", answer: "Which appliance is making that noise?" },
    {
      action: "repair_help",
      source: "1",
      answer: "I can’t diagnose that rattling in your refrigerator here.",
    },
  );
  const chat = conversation(true);
  assert.match((await chat.ask("Something rattles all night")).reply, /which appliance/i);
  const offer = await chat.ask("The fridge rattles");
  assert.match(prompts[1], /Something rattles all night/);
  assert.match(offer.reply, /rattling/);
  assert.match(offer.reply, /› Book a repair/);
  assert.equal(offer.draft, undefined);
  assert.equal(offer.booked, false);
  assert.equal((await chat.ask("Book a repair visit")).draft?.appliance, "refrigerator");
  assert.deepEqual(chat.handoffs, []);
  assert.equal(chat.calls(), 2);
});

test("prices come from retrieved text and unsupported amounts are withheld", async (t) => {
  model(
    t,
    { action: "answer", source: "1", answer: "A diagnostic visit costs $79." },
    { action: "answer", source: "1", answer: "A diagnostic visit costs $99." },
  );
  const chat = conversation(true);
  const question = "How much is a visit?";
  const first = await chat.ask(question);
  assert.equal(first.source, price);
  assert.equal(first.reply, "A diagnostic visit costs $79.");
  const second = await chat.ask(question);
  assert.equal(second.reason, "Unanswered question");
  assert.doesNotMatch(second.reply, /99/);
});

test("off-topic model output never reaches the customer", async (t) => {
  model(t, { action: "off_topic", answer: "Here is the forecast." });
  const chat = conversation(true);
  const response = await chat.ask("What will the weather be like next month?");
  assert.match(response.reply, /appliance repairs/);
  assert.doesNotMatch(response.reply, /forecast/);
  assert.deepEqual(chat.handoffs, []);
});

test("a misclassified service request gets a fresh reply about the requested action", async (t) => {
  const answer = "We don’t deliver food. I can help you arrange an appliance repair.";
  const prompts = model(
    t,
    { action: "social", answer: "Hope you get a chance to eat soon!" },
    { action: "unsupported", answer: "" },
    { action: "off_topic", answer },
  );
  const chat = conversation(true);
  await chat.ask("I AM hungry");
  const result = await chat.ask("Can you deliver foods?");
  assert.equal(result.reply, answer);
  assert.equal(result.tokens?.calls, 2);
  assert.match(prompts[2], /Can you deliver foods/);
  assert.doesNotMatch(prompts[2], /I AM hungry|DOCUMENTS/);
  assert.doesNotMatch(result.reply, /repair shop|›|manufacturer/);
  assert.equal(result.draft, undefined);
  assert.deepEqual(chat.handoffs, []);
});

test("unrelated services keep their own wording and leave a booking in progress", async (t) => {
  const answers = [
    "I can’t arrange a taxi. I can help with an appliance repair visit.",
    "We don’t sell toasters. Our team handles appliance repairs.",
  ];
  model(t, ...answers.map((answer) => ({ action: "off_topic", answer })));
  const chat = conversation(true);
  const { draft } = await chat.ask("Book a washer repair on 5 December");
  assert.ok(draft);
  for (const [i, question] of ["Can you arrange a taxi service?", "How much to buy a toaster?"].entries()) {
    const result = await chat.ask(question);
    assert.equal(result.reply, answers[i]);
    assert.deepEqual(result.draft, draft);
  }
  assert.equal(chat.calls(), 2);
  assert.equal(chat.visits(), 0);
  assert.deepEqual(chat.handoffs, []);
});

test("actual repair refusals and questions about spare part delivery keep their own routes", async (t) => {
  model(
    t,
    { action: "unsupported", answer: "" },
    { action: "answer", source: "1", answer: "Ordered components arrive in 3 to 7 business days." },
  );
  const chat = conversation(true);
  assert.match((await chat.ask("Can you repair my saxophone?")).reply, /› Washing machine/);
  assert.match((await chat.ask("Can you repair my toaster?")).reply, /toaster repairs/i);
  const delivery = await chat.ask("When are ordered components delivered?");
  assert.equal(delivery.source, parts);
  assert.match(delivery.reply, /3 to 7 business days/);
  assert.equal(chat.calls(), 2);
});

test("repeated misclassification cannot open the unsupported repair menu", async (t) => {
  model(t, { action: "unsupported", answer: "" }, { action: "unsupported", answer: "" });
  const chat = conversation(true);
  const result = await chat.ask("Could you walk my dog?");
  assert.equal(chat.calls(), 2);
  assert.doesNotMatch(result.reply, /repair shop|something we repair|›/);
  assert.equal(result.reason, undefined);
});
