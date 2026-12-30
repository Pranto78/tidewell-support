import { NextRequest, NextResponse } from "next/server";
import { visitOptions } from "@/lib/booking";
import { db } from "@/lib/db";

// Neighbourhoods for the booking form, plus open windows once an area and appliance are chosen.
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const area = (searchParams.get("area") ?? "").slice(0, 60);
  const appliance = (searchParams.get("appliance") ?? "").slice(0, 60);
  try {
    return NextResponse.json(await visitOptions(db(), area, appliance), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json({ error: "Open times couldn’t be loaded." }, { status: 503 });
  }
}
