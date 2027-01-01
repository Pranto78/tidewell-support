import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { immediate, runTurn } from "../lib/agent";
import type { Message } from "../lib/chats";
import { quickAnswer } from "../lib/knowledge";
import { retrieve } from "../lib/retrieval";

const guide = "operations/booking-guide.md";
const safety = "operations/emergency-and-safety.md";
const complaints = "policies/complaints-and-escalation.md";
const docs = [guide, safety, complaints, "company/appliances-we-service.md"].map((source) => ({
  source,
  body: "",
}));

// Exercise the full reply including the text appended after a handoff is recorded.
function conversation(mockModel = false) {
  const messages: Message[] = [];
  const handoffs: string[] = [];
  const chat = { id: "test", state: {} };
  let modelCalls = 0;
  const client = {
    async query(sql: string, args: string[]) {
      if (sql.includes("INSERT INTO conversations") || sql.includes("FROM conversations WHERE id"))
        return { rows: [chat] };
      if (sql.includes("SELECT role,body,source")) return { rows: messages.toReversed() };
      if (sql.includes("INSERT INTO handoffs")) handoffs.push(args[1]);
      if (sql.includes("json_agg")) return { rows: [{ docs }] };
      if (sql.includes("model_call_count")) {
        modelCalls++;
        if (!mockModel) throw Error("Unexpected model request");
        return { rows: [{ calls: modelCalls }] };
      }
      if (sql.includes("INSERT INTO messages")) {
        messages.push({ role: "user", body: args[1] }, { role: "assistant", body: args[2], source: args[3] });
        chat.state = JSON.parse(args[6]);
        return { rows: [{ title: args[1] }] };
      }
      return { rows: [] };
    },
    release() {},
  };
  const pool = { connect: async () => client } as unknown as Pool;
  return {
    ask: (message: string) => runTurn(pool, { message }, "browser", chat.id),
    handoffs,
    calls: () => modelCalls,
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

test("weekend visits, office hours and actual booking requests stay separate", async () => {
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

test("an incomplete fault report gets a clarifying question", async () => {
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
    assert.equal(retrieve(docs, query, "dryer", docs[3].source)[0]?.source, expected, query);
});

test("model classifications use reviewed replies and never forward invented text", async (t) => {
  process.env.GROQ_API_KEY = "offline-test";
  let action = "";
  t.mock.method(globalThis, "fetch", async () => {
    const content = JSON.stringify({ action, source: "0", answer: "Invented advice" });
    return Response.json({ choices: [{ message: { content } }] });
  });
  for (const [kind, reason] of [
    ["conduct_complaint", "Complaint about technician conduct"],
    ["electric_shock", "Electrical injury"],
    ["handoff", "Unanswered question"],
  ]) {
    action = kind;
    const chat = conversation(true);
    const { reply } = await chat.ask("Something unexpected happened yesterday");
    assert.equal(chat.calls(), 1);
    assert.deepEqual(chat.handoffs, [reason]);
    assert.doesNotMatch(reply, /invented|question for our repair team/i);
  }
});
