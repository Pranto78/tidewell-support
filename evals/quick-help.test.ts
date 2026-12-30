import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { POST } from "../app/api/chat/route";
import { immediate } from "../lib/agent";
import { quickAnswer } from "../lib/knowledge";
import { eligible, readDraft, requestsVisit, visitDraft } from "../lib/booking";
import { choiceMessage } from "../lib/choices";
import { asksTracking } from "../lib/lookup";
import { exclusion, fullAddress, nextOpenings, parseCoverage, visitErrors } from "../lib/visit-rules";

test("the current price list governs the visit fee", () => {
  const result = quickAnswer("How much is a visit?")!;
  assert.equal(result.source, "pricing/price-list-march-2026.md");
  assert.match(result.reply, /\$79/);
  assert.doesNotMatch(result.reply, /\$59/);
});

test("current warranty", () => {
  const result = quickAnswer("What does the warranty cover?")!;
  assert.match(result.reply, /90 days/);
  assert.match(result.reply, /12 months/);
});

test("emergencies and refund requests bypass generation", () => {
  assert.match(immediate("I smell gas, book me a visit")!.reply, /outside/);
  assert.match(immediate("I want a $30 refund")!.reason!, /Refund/);
  assert.match(immediate("I got an electric shock")!.reason!, /injury/);
});

test("refund wording takes priority over price, order and visit wording", () => {
  for (const message of [
    "Can I have $20 back please?",
    "Please return the $40 I paid for the repair.",
    "I was charged $79 for a visit. Can I get that $79 back?",
    "Could you reverse the $79 charge on my card?",
    "Can I get 50 dollars back for TW-1001?",
    "I was charged twice for a washer visit",
    "Please reimburse me for the last visit",
  ])
    assert.match(immediate(message)?.reason ?? "", /Refund review/, message);
  assert.match(immediate("Can I get it back?", "I already paid $40")!.reason!, /Refund review/);
  for (const message of [
    "Can you call me back about the travel fee?",
    "What do you charge for a return visit?",
    "How do refunds work?",
    "What is your refund policy?",
    "Does the fault have to return within 90 days?",
    "I need a technician to come back tomorrow.",
  ])
    assert.doesNotMatch(immediate(message)?.reason ?? "", /Refund review/, message);
});

test("eligible staff respect area, equipment and closures", () => {
  const morning = "08:00-12:00";
  assert.deepEqual(eligible("2026-12-07", morning, "B", "dishwasher"), ["Sam Okafor"]);
  assert.equal(eligible("2026-12-05", morning, "B", "dishwasher").length, 0);
  assert.equal(eligible("2026-12-05", "16:00-19:00", "A", "refrigerator").length, 0);
  for (const day of [6, 24, 25, 26, 27])
    assert.equal(eligible("2026-12-" + String(day).padStart(2, "0"), morning, "A", "refrigerator").length, 0);
  assert.equal(readDraft("dishwasher tomorrow afternoon").day, "2026-12-02");
  assert.ok(exclusion("Vellmar"));
});

test("empty and oversized messages are rejected", async () => {
  for (const message of [" ", "x".repeat(1001)]) {
    const response = await POST(
      new NextRequest("http://localhost/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message }),
      }),
    );
    assert.equal(response.status, 400);
  }
});

test("repair requests with a deadline and booking questions start a visit", () => {
  for (const message of [
    "It's not freezing the foods inside i need to repair it by tomorrow",
    "How can I make a booking?",
    "How can make a book",
    "Can you fix my fridge tomorrow?",
    "I need it repaired",
    "Please send someone",
    "ok then fix my washing machine",
    "Book an electric oven repair",
    "dishwasher repair",
    "Book it",
    "Can you come tomorrow morning to look at my fridge in Eastgate?",
  ])
    assert.equal(requestsVisit(message), true, message);
  for (const message of [
    "How much does a repair cost?",
    "What do I need to book?",
    "What is the booking policy?",
    "Do you repair fridges?",
    "Should I repair my old washer?",
    "How can I fix it myself?",
    "Don't book anything",
    "Please return the $40 I paid for the repair.",
    "Please send the invoice for my repair",
    "Do I need to pay a deposit before booking?",
    "How long does a repair visit take?",
  ])
    assert.equal(requestsVisit(message), false, message);
});

test("booking uses recent service details without reusing sensitive fields or a previous confirmation", () => {
  const request = "It's not freezing the foods inside i need to repair it by tomorrow";
  const draft = visitDraft(request, ["Freeze", "refrigerator"]);
  assert.equal(draft.appliance, "refrigerator");
  assert.equal(draft.day, "2026-12-02");
  assert.equal(draft.fault, "not freezing");
  assert.equal(draft.confirm, undefined);
  const shortcut = visitDraft("Book a repair visit", ["refrigerator", request]);
  assert.deepEqual(shortcut, draft);
  const changed = visitDraft("Book a dishwasher", ["refrigerator", "not cooling"]);
  assert.equal(changed.appliance, "dishwasher");
  assert.equal(changed.fault, undefined);
  assert.equal(visitDraft("Book a repair visit", ["washer", "Cancel"]).appliance, undefined);
  assert.equal(
    visitDraft("Book a repair visit", ["Check this visit · 5550101234 · fridge"]).phone,
    undefined,
  );
  assert.equal(visitDraft("tomorrow", [], { confirm: "expired" }).confirm, undefined);
});

const coverage = parseCoverage(`# Service areas

## Zone A (no travel fee)

- Eastgate

## Zone B (travel fee applies, see the current price list)

- Old Harbor

## Areas we no longer serve

We no longer send technicians to **Dunmore** or **Ashby**. Existing claims are handled by the office.

We do not serve any area that is not listed in Zone A or Zone B.`);
const details = {
  name: "Demo Customer",
  phone: "5550101234",
  address: "12 Sample Road",
  area: "Old Harbor",
  appliance: "washing machine",
  brand: "Example",
  fault: "not draining",
  day: "2026-12-07",
  window: "12:00-16:00" as const,
};
const open = { "2026-12-03": ["16:00-19:00"], "2026-12-07": ["12:00-16:00", "16:00-19:00"] };

test("neighbourhoods come from the service-area document", () => {
  assert.deepEqual(coverage, {
    areas: [
      { name: "Eastgate", zone: "A" },
      { name: "Old Harbor", zone: "B" },
    ],
    former: ["Dunmore", "Ashby"],
  });
});

test("the visit form accepts an open slot and explains an unavailable one", () => {
  assert.deepEqual(Object.values(visitErrors(details, coverage, open)).filter(Boolean), []);
  const errors = (change: object) => visitErrors({ ...details, ...change }, coverage, open);
  const friday = errors({ day: "2026-12-04" });
  assert.match(friday.day!, /No technician.*Friday 4 December/);
  assert.match(friday.window!, /12:00-16:00 is unavailable/);
  const time = errors({ window: "08:00-12:00" });
  assert.equal(time.day, undefined);
  assert.match(time.window!, /08:00-12:00 is unavailable on Monday 7 December/);
  assert.match(errors({ day: "2026-12-06" }).day!, /Sundays/);
  assert.match(errors({ day: "2026-12-25" }).day!, /closed/);
  assert.match(errors({ day: "2026-12-01" }).day!, /Same-day/);
  assert.match(errors({ day: "2027-01-04" }).day!, /2 to 31 December/);
  assert.match(errors({ day: "" }).day!, /Choose a date/);
  assert.match(
    visitErrors({ ...details, day: "2026-12-05", window: "16:00-19:00" }).window!,
    /evening visits on Saturdays/,
  );
});

test("typed neighbourhoods must match the service area", () => {
  const area = (name: string) => visitErrors({ ...details, area: name }, coverage, open).area;
  assert.equal(area(" old harbour "), undefined);
  assert.match(area("Springfield")!, /don’t visit Springfield.*Eastgate, Old Harbor/);
  assert.match(area("Dunmore")!, /no longer visit Dunmore/);
  assert.match(visitErrors({ ...details, address: "Old Harbor" }, coverage).address!, /street/);
  assert.match(visitErrors({ ...details, brand: "Vellmar" }, coverage).brand!, /certification/);
  assert.equal(readDraft("Book a washer in Old Harbor").area, "Old Harbor");
  assert.equal(readDraft("Book a washer in Old Harbor").address, undefined);
  const typo = visitDraft("ok book it", ["hi my frige stop working"]);
  assert.deepEqual([typo.appliance, typo.fault], ["refrigerator", "stop working"]);
  assert.equal(fullAddress(details), "12 Sample Road, Old Harbor");
  assert.equal(
    fullAddress({ address: "12 Sample Road, Old Harbor", area: "Old Harbor" }),
    "12 Sample Road, Old Harbor",
  );
});

test("suggested times start from the requested date, then look earlier", () => {
  assert.deepEqual(nextOpenings(open, "2026-12-04", 3), [
    { day: "2026-12-07", window: "12:00-16:00" },
    { day: "2026-12-07", window: "16:00-19:00" },
    { day: "2026-12-03", window: "16:00-19:00" },
  ]);
});

test("tracking questions are recognised without catching new bookings", () => {
  for (const message of [
    "Check my order status",
    "How can I track my booking?",
    "what is my order ID",
    "Where is my repair?",
    "I need a order to track",
    "order tracking",
    "track",
    "show me my orders",
    "i have an order",
    "I can’t find my order ID",
    "When is my visit?",
    "Track another order",
    "my order",
  ])
    assert.equal(asksTracking(message), true, message);
  assert.equal(choiceMessage("TW-2001 · Dishwasher"), "Track TW-2001");
  for (const message of [
    "Book a repair visit",
    "I want to order a repair",
    "How much is a visit?",
    "Can I have a booking tomorrow?",
    "I don't have a washer",
  ])
    assert.equal(asksTracking(message), false, message);
});
