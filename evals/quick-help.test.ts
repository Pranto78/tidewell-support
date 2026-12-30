import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { POST } from "../app/api/chat/route";
import { immediate, quickAnswer } from "../lib/agent";
import { eligible, readDraft, exclusion } from "../lib/booking";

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

test("eligible staff respect area, equipment and closures", () => {
  const morning = "08:00-12:00";
  assert.deepEqual(eligible("2026-12-07", morning, "Fenwick", "dishwasher"), ["Sam Okafor"]);
  assert.equal(eligible("2026-12-05", morning, "Fenwick", "dishwasher").length, 0);
  assert.equal(eligible("2026-12-05", "16:00-19:00", "Eastgate", "refrigerator").length, 0);
  for (const day of [6, 24, 25, 26, 27])
    assert.equal(
      eligible("2026-12-" + String(day).padStart(2, "0"), morning, "Eastgate", "refrigerator").length,
      0,
    );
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
