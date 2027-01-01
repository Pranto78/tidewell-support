# Tidewell Support

[Try the chat](https://tidewell-support.vercel.app/) · [Staff dashboard](https://tidewell-support.vercel.app/staff) · [Engineering decisions](DECISIONS.md)

Tidewell is a fictional appliance repair service. Customers can ask about prices, track an order, book a repair or talk to staff. Staff can read conversations, reply to handoffs and review bookings.

Ask **“How much is a visit in Pinecrest?”** then **“And Eastgate?”** The $79 diagnostic fee stays the same. Travel drops from $25 to $0.

The demo treats **1 December 2026** as today and saves transcripts. Use fictional details. Staff credentials are shared privately.

## How the AI handles a message

The [chat API](app/api/chat/route.ts) passes each message to the [agent](lib/agent.ts). The agent checks whether it can handle the request directly before calling the language model.

```mermaid
flowchart TD
    customer["Customer message"] --> api["app/api/chat/route.ts<br/>Receive and validate the request"]
    api --> agent{"lib/agent.ts · Orchestration<br/>Can the backend handle this directly?"}
    agent -->|Yes| rules["Use a prepared reply or run a workflow<br/>such as order tracking or booking"]
    agent -->|Knowledge question| rag["lib/retrieval.ts · Lexical RAG<br/>Rank documents by keyword matches<br/>and select up to three"]
    agent -->|Small talk| casual["lib/prompt.ts · Conversational prompt"]
    casual --> model
    rag --> prompt["lib/prompt.ts · Prompt engineering<br/>Combine the documents with business rules"]
    prompt --> model["Groq LLM<br/>Generate a reply and choose an action"]
    model --> output["lib/retrieval.ts · Structured output<br/>Validate the JSON response with Zod"]
    output -->|Missing context, once| lookup["Select another approved document"]
    lookup --> prompt
    output --> checks["lib/scope.ts · lib/retrieval.ts · lib/agent.ts<br/>Apply guardrails and check the source"]
    checks --> action["Answer, ask a follow-up question,<br/>start a workflow or hand off to staff"]
    rules --> reply["Customer receives a reply"]
    action --> reply
```

The [seed script](scripts/import-data.ts) cleans 19 approved Markdown files and stores them in PostgreSQL. For retrieval, [`retrieve()`](lib/retrieval.ts) matches terms like “fridge” and “refrigerator” and uses recent conversation context to rank documents. With this small collection, the search runs in TypeScript without embeddings or pgvector.

If a question uses unfamiliar wording, the model can request one more document from the list of public files. The backend checks that selection and sends a revised set of up to three documents for a second answer. Both calls count toward the demo budget.

The backend filters chat history and masks email addresses and phone numbers before sending the prompt to Groq. It handles safety alerts, booking confirmations and order verification directly. Reviewed FAQ replies remain available during model outages.

## Run locally

You'll need Node.js 24, npm, a Groq API key and two PostgreSQL databases.

```sh
git clone https://github.com/Pranto78/tidewell-support.git
cd tidewell-support
npm ci
```

1. Place the supplied `tidewell-data-pack/` beside `package.json`. It must contain `orders.csv` and `docs/`. The client files are excluded from Git.
2. Copy [.env.example](.env.example) to `.env.local`. Use separate Neon pooled URLs for `DATABASE_URL` (app) and `EVAL_DATABASE_URL` (database name must be `tidewell_eval`).
3. Set `GROQ_API_KEY`, keep the default `AI_MODEL`, and choose a `STAFF_EMAIL` and unique `STAFF_PASSWORD` (16–128 characters).
4. Generate `SESSION_SECRET` with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` and paste the output into `.env.local`.

```sh
npm run seed
npm run seed:staff
npm run dev
```

Open [local chat](http://localhost:3000/) or [local staff sign-in](http://localhost:3000/staff). Use the staff credentials you just seeded.

## Run the evaluations

```sh
npm run evals
```

The [runner](evals/run.ts) loads the supplied data into `tidewell_eval`, calls Groq when needed and prints pass rates for 20 core conversations and 17 extra cases. It also checks booking conflicts, browser privacy and staff replies. Run `npm test` for offline tests.

## Deploy on Vercel

Import the repository as a Next.js project. Seed the app database locally first. Set only `DATABASE_URL`, `GROQ_API_KEY`, `AI_MODEL` and `SESSION_SECRET` in Production. Keep the staff seed credentials and evaluation database URL local.
