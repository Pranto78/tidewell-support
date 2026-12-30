import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { replyAsStaff } from "@/lib/chats";
import { db } from "@/lib/db";
import { cookieName, getStaff, sameOrigin } from "@/lib/staff";

const reply = z.object({ chat: z.uuid(), body: z.string().trim().min(1).max(1000) });

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  if (Number(request.headers.get("content-length")) > 8192)
    return NextResponse.json({ error: "Please shorten the reply." }, { status: 413 });
  try {
    if (!(await getStaff(request.cookies.get(cookieName)?.value)))
      return NextResponse.json({ error: "Your session has ended. Please sign in again." }, { status: 401 });
    const input = reply.safeParse(await request.json().catch(() => null));
    if (!input.success)
      return NextResponse.json({ error: "Write a reply of up to 1000 characters." }, { status: 400 });
    if (!(await replyAsStaff(db(), input.data.chat, input.data.body)))
      return NextResponse.json({ error: "This chat was not handed to the office." }, { status: 404 });
    return NextResponse.json({ sent: true });
  } catch {
    return NextResponse.json({ error: "The reply wasn’t sent. Please try again." }, { status: 503 });
  }
}
