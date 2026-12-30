import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { POST } from "../app/staff/session/route";
import { POST as reply } from "../app/staff/reply/route";
import { GET as changes } from "../app/staff/changes/route";
import { hashPassword, matchesPassword } from "../lib/password";
import { cookieOptions, getStaff } from "../lib/staff";

function form(origin?: string, fields = { intent: "logout" }) {
  const body = new URLSearchParams(fields).toString();
  return new NextRequest("https://tidewell.example/staff/session", {
    method: "POST",
    headers: {
      host: "tidewell.example",
      ...(origin && { origin }),
      "content-type": "application/x-www-form-urlencoded",
      "content-length": String(Buffer.byteLength(body)),
    },
    body,
  });
}

test("login and logout require the staff site's origin", async () => {
  assert.equal((await POST(form())).status, 403);
  assert.equal((await POST(form("https://other.example"))).status, 403);
  assert.equal((await POST(form("https://other.example", { intent: "login" }))).status, 403);
});

test("incomplete login never issues a session", async () => {
  const result = await POST(form("https://tidewell.example", { intent: "login" }));
  assert.equal(result.status, 303);
  assert.equal(result.headers.get("location"), "/staff?error=invalid");
  assert.equal(result.headers.has("set-cookie"), false);
});

test("anonymous and malformed sessions grant no staff access", async () => {
  assert.equal(await getStaff(), null);
  assert.equal(await getStaff("invalid"), null);
  assert.equal((await changes(new NextRequest("https://tidewell.example/staff/changes"))).status, 401);
});

test("staff cookies are inaccessible to scripts and scoped to same-site use", () => {
  assert.equal(cookieOptions.httpOnly, true);
  assert.equal(cookieOptions.sameSite, "strict");
  assert.equal(cookieOptions.secure, process.env.NODE_ENV === "production");
});

test("staff password hashes are salted and verify only the right password", async () => {
  const password = "only for this unit test";
  const encoded = await hashPassword(password);
  assert.notEqual(encoded, await hashPassword(password));
  assert.equal(await matchesPassword(password, encoded), true);
  assert.equal(await matchesPassword("wrong", encoded), false);
});

test("staff replies need the site's origin and a signed-in session", async () => {
  const send = (origin: string) =>
    reply(
      new NextRequest("https://tidewell.example/staff/reply", {
        method: "POST",
        headers: { host: "tidewell.example", origin, "content-type": "application/json" },
        body: JSON.stringify({ chat: "7d1c2f4e-7b53-4c36-9a44-2f7a7d3c1b10", body: "Hello" }),
      }),
    );
  assert.equal((await send("https://other.example")).status, 403);
  assert.equal((await send("https://tidewell.example")).status, 401);
});
