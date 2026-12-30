# Tidewell Support

[Try the chat](https://tidewell-support.vercel.app/) · [Staff dashboard](https://tidewell-support.vercel.app/staff) · [Engineering decisions](DECISIONS.md)

Tidewell is a fictional appliance repair service. Customers can ask about prices, track an order, book a repair or talk to staff. Staff can read conversations, reply to handoffs and review bookings.

Ask **“How much is a visit in Pinecrest?”** then **“And Eastgate?”** The $79 diagnostic fee stays the same. Travel drops from $25 to $0.

The demo treats **1 December 2026** as today and saves transcripts. Use fictional details. Staff credentials are shared privately.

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

The [runner](evals/run.ts) loads the supplied data into `tidewell_eval`, calls Groq when needed and prints pass rates for 20 core conversations and 16 extra cases. It also checks booking conflicts, browser privacy and staff replies. Run `npm test` for offline tests.

## Deploy on Vercel

Import the repository as a Next.js project. Seed the app database locally first. Set only `DATABASE_URL`, `GROQ_API_KEY`, `AI_MODEL` and `SESSION_SECRET` in Production. Keep the staff seed credentials and evaluation database URL local.
