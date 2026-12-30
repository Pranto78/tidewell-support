import Groq from "groq-sdk";
import { NextRequest, NextResponse } from "next/server";
import { configInput, saveConfig } from "@/lib/ai-config";
import { db } from "@/lib/db";
import { cookieName, getStaff, sameOrigin } from "@/lib/staff";

function failure(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return failure("Not allowed.", 403);
  try {
    if (!(await getStaff(request.cookies.get(cookieName)?.value)))
      return failure("Please sign in again.", 401);
    if (
      !request.headers.get("content-type")?.startsWith("application/json") ||
      Number(request.headers.get("content-length")) > 1024
    )
      return failure("Invalid request.", 400);
    const input = configInput.safeParse(await request.json().catch(() => null));
    if (!input.success) return failure("Choose a supported model and check the Groq key format.", 400);
    if (input.data.remove && !process.env.GROQ_API_KEY)
      return failure("Configure the environment key first.", 400);
    const config = await saveConfig(db(), input.data);
    if (!config) return failure("This key does not have access to the selected model.", 422);
    return NextResponse.json(config, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof Groq.APIError)
      return failure(
        "Groq could not verify this key for the selected model. Your settings are unchanged.",
        422,
      );
    return failure("Couldn’t save settings. Please try again.", 503);
  }
}
