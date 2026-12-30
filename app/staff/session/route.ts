import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { cookieName, cookieOptions, signIn, signOut } from "@/lib/staff";

const credentials = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(1).max(128),
});

function back(error?: "invalid" | "limited" | "unavailable") {
  return new NextResponse(null, {
    status: 303,
    headers: {
      Location: error ? `/staff?error=${error}` : "/staff",
      "Cache-Control": "no-store",
    },
  });
}

export async function POST(request: NextRequest) {
  const scheme = cookieOptions.secure ? "https:" : request.nextUrl.protocol;
  const host = request.headers.get("host");
  if (!host || request.headers.get("origin") !== `${scheme}//${host}`) {
    return new Response(null, { status: 403 });
  }
  const type = request.headers.get("content-type")?.split(";")[0];
  if (type !== "application/x-www-form-urlencoded") return new Response(null, { status: 415 });
  const size = Number(request.headers.get("content-length"));
  if (!size || size > 4096) return new Response(null, { status: 413 });

  try {
    const form = await request.formData();
    if (form.get("intent") === "logout") {
      await signOut(request.cookies.get(cookieName)?.value);
      const response = back();
      response.cookies.set(cookieName, "", { ...cookieOptions, maxAge: 0 });
      return response;
    }
    if (form.get("intent") !== "login") return new Response(null, { status: 400 });
    const input = credentials.safeParse({ email: form.get("email"), password: form.get("password") });
    if (!input.success) return back("invalid");
    const result = await signIn(input.data.email, input.data.password);
    if ("error" in result) return back(result.error);
    const response = back();
    response.cookies.set(cookieName, result.token, cookieOptions);
    return response;
  } catch {
    console.error("Staff session request failed");
    return back("unavailable");
  }
}
