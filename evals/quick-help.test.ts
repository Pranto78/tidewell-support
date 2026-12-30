import assert from "node:assert/strict";
import test from "node:test";
import { POST } from "../app/api/chat/route";

function send(message: string) {
  return POST(new Request("http://localhost/api/chat", {
    method: "POST",
    body: JSON.stringify({ message }),
  }));
}

test("the current price list governs the visit fee", async () => {
  const response = await send("How much is a visit?");
  assert.equal(response.status, 200);
  const { reply, source } = await response.json();
  assert.equal(source, "pricing/price-list-march-2026.md");
  assert.match(reply, /\$79/);
  assert.doesNotMatch(reply, /\$59/);
});

test("the warranty uses the current policy", async () => {
  const { reply } = await (await send("What does the warranty cover?")).json();
  assert.match(reply, /90 days/);
  assert.match(reply, /12 months/);
});

test("unsupported messages cannot trigger a booking", async () => {
  assert.equal((await send("Book me for tomorrow")).status, 422);
});

test("empty and oversized messages are rejected", async () => {
  assert.equal((await send("    ")).status, 400);
  assert.equal((await send("x".repeat(1001))).status, 400);
});
