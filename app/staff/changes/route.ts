import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { cookieName, getStaff } from "@/lib/staff";

// No customer details or session extension for background checks.
export async function GET(request: NextRequest) {
  const chat = request.nextUrl.searchParams.get("chat");
  if (chat !== null && !z.uuid().safeParse(chat).success) return new Response(null, { status: 400 });
  try {
    if (!(await getStaff(request.cookies.get(cookieName)?.value, false)))
      return new Response(null, { status: 401 });
    const { rows } = chat
      ? await db().query("SELECT coalesce(max(id),0)::text AS version FROM messages WHERE chat=$1", [chat])
      : await db()
          .query(`SELECT concat_ws(':',count(*),count(cancelled_at),coalesce(sum(reschedules),0)) AS version
          FROM visits WHERE chat IS NOT NULL`);
    return NextResponse.json(rows[0], { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return new Response(null, { status: 503 });
  }
}
