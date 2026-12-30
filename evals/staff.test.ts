import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { POST } from "../app/staff/session/route";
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
