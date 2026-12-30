import { z } from "zod";
import { answerQuestion } from "@/lib/agent";

const requestBody = z.object({ message: z.string().trim().min(1).max(1000) });

export async function POST(request: Request) {
  const input = requestBody.safeParse(await request.json().catch(() => null));
  if (!input.success) {
    return Response.json({ error: "Enter a valid question." }, { status: 400 });
  }

  const answer = answerQuestion(input.data.message);
  if (!answer) {
    return Response.json(
      { error: "Please call the office at (555) 010-0100 for help with that question." },
      { status: 422 },
    );
  }
  return Response.json(answer);
}
