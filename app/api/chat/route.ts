import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { historyFor, runTurn } from "@/lib/agent";
import { describe } from "@/lib/booking";
import { db } from "@/lib/db";
import { formSchema } from "@/lib/visit-rules";

const requestBody = z.object({
  message: z.string().trim().min(1).max(1000),
  details: formSchema.optional(),
  confirmation: z.uuid().optional(),
});
const secure = process.env.NODE_ENV === "production";
const name = secure ? "__Host-tidewell-chat" : "tidewell-chat";
const options = { path: "/", httpOnly: true, secure, sameSite: "strict", maxAge: 3600 } as const;
const failure = () =>
  NextResponse.json(
    { error: "I couldn’t save your request. Please retry or call (555) 010-0100." },
    { status: 503 },
  );

export async function GET(request: NextRequest) {
  const token = request.cookies.get(name)?.value;
  try {
    return NextResponse.json(token ? await historyFor(db(), token) : { messages: [] }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return failure();
  }
}

export async function DELETE(request: NextRequest) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return new Response(null, { status: 403 });
  const token = request.cookies.get(name)?.value;
  if (token) {
    try {
      await db().query("UPDATE conversations SET guest_hash=gen_random_uuid()::text WHERE guest_hash=$1", [
        createHash("sha256").update(token).digest("hex"),
      ]);
    } catch {
      return failure();
    }
  }
  const response = NextResponse.json({ messages: [] });
  response.cookies.set(name, "", { ...options, maxAge: 0 });
  return response;
}

export async function POST(request: NextRequest) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return new Response(null, { status: 403 });
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    Number(request.headers.get("content-length")) > 8192
  )
    return new Response(null, { status: 400 });
  const input = requestBody.safeParse(await request.json().catch(() => null));
  if (!input.success)
    return NextResponse.json(
      {
        error:
          input.error.issues.find((issue) => issue.path[0] === "details" && issue.path.length > 1)?.message ??
          "Please check your message and try again.",
      },
      { status: 400 },
    );
  if (input.data.details) input.data.message = "Check this visit — " + describe(input.data.details);
  try {
    const ip = process.env.VERCEL ? request.headers.get("x-real-ip") || "unknown" : "local";
    const key = createHash("sha256").update(ip).digest("hex");
    const { rowCount } = await db().query(
      `INSERT INTO request_limits(bucket) VALUES($1)
      ON CONFLICT(bucket) DO UPDATE SET
        hits=CASE WHEN request_limits.since<=now()-interval '1 minute' THEN 1 ELSE request_limits.hits+1 END,
        since=CASE WHEN request_limits.since<=now()-interval '1 minute' THEN now() ELSE request_limits.since END
      WHERE request_limits.hits<20 OR request_limits.since<=now()-interval '1 minute'`,
      [key],
    );
    if (!rowCount)
      return NextResponse.json(
        { error: "Please wait a minute before sending another message." },
        { status: 429 },
      );
    const result = await runTurn(db(), input.data, request.cookies.get(name)?.value);
    const response = NextResponse.json({
      reply: result.reply,
      source: result.source,
      draft: result.draft,
      booked: result.booked,
      message: input.data.message,
    });
    response.cookies.set(name, result.token, options);
    return response;
  } catch {
    return failure();
  }
}
