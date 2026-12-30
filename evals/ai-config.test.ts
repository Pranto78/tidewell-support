import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { NextRequest } from "next/server";
import Groq from "groq-sdk";
import { POST } from "../app/staff/ai-config/route";
import { configInput, models, openKey, publicConfig, sealKey, withFallback } from "../lib/ai-config";

test("AI settings require same-origin signed-in staff", async () => {
  for (const [origin, status] of [
    ["https://other.example", 403],
    ["https://tidewell.example", 401],
  ] as const) {
    const request = new NextRequest("https://tidewell.example/staff/ai-config", {
      method: "POST",
      headers: { host: "tidewell.example", origin },
    });
    assert.equal((await POST(request)).status, status);
  }
  assert.equal(configInput.safeParse({ model: "unapproved" }).success, false);
  assert.equal(configInput.safeParse({ model: models[0], key: "abc" }).success, false);
});

test("saved Groq credentials are randomized, tamper checked and excluded from the dashboard", () => {
  process.env.SESSION_SECRET = randomBytes(32).toString("hex");
  const key = "gsk_" + randomBytes(24).toString("hex");
  const sealed = sealKey(key);
  assert.notDeepEqual(sealed, sealKey(key));
  assert.equal(sealed.includes(key), false);
  assert.equal(openKey(sealed), key);
  sealed[30] ^= 1;
  assert.throws(() => openKey(sealed));
  assert.equal(
    JSON.stringify(publicConfig({ key, model: models[1], unreadable: false })).includes(key),
    false,
  );
});

test("a rejected or exhausted dashboard key falls back to the environment once", async () => {
  process.env.GROQ_API_KEY = "env-test";
  for (const status of [401, 403, 429]) {
    const calls: string[] = [];
    const result = await withFallback(
      { key: "saved-test", model: models[1], unreadable: false },
      async (model, key) => {
        calls.push(key);
        if (key === "saved-test") throw new Groq.APIError(status, undefined, "Unavailable", undefined);
        return model;
      },
    );
    assert.deepEqual(calls, ["saved-test", "env-test"]);
    assert.equal(result, models[1]);
  }
  const used: string[] = [];
  await assert.rejects(
    withFallback({ model: models[0], unreadable: false }, async (model) => {
      used.push(model);
      throw new Groq.APIError(429, undefined, "Limited", undefined);
    }),
  );
  assert.deepEqual(used, models);
});
